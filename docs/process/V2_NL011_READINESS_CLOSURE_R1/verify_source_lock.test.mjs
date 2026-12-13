#!/usr/bin/env node
/**
 * NL-011 · 执行来源模板验证器的离线场景测试（候选工具）
 *
 * 它在**临时目录**里造一个假的来源根、一份假的清单和一份假的模板，然后逐个场景
 * 验证验证器的判定：成功分支、删项、加项、错摘要、重复路径、路径越界、
 * 实际消费关系，以及 **fail-closed 的缺字段/空证据/未锁端点** 三类防御。
 *
 * 它**不读真实仓库、不启动 Host、不渲染、不写任何仓库位置**；
 * 临时目录用完即删。
 *
 * 运行：`node verify_source_lock.test.mjs`   （退出码 0 = 全部场景符合预期）
 */

import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import assert from "node:assert/strict";
import { verifyRoot, manifestContentDigest, pathEscapes, normalizeRelativePath } from "./verify_source_lock.mjs";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const dirs = [];

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "nl011-source-lock-test-"));
  dirs.push(dir);
  return dir;
}

function write(root, rel, text) {
  const target = join(root, rel);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
  return sha256(text);
}

/** 造一份「两条行 + 一条边」的清单与绑定它的模板。 */
function fixture() {
  const root = workspace();
  const a = write(root, "src/a.ts", "export const A = 1;\n");
  const b = write(root, "src/b.ts", "import { A } from './a.js';\nexport const B = A;\n");
  const manifest = {
    format: "test.source-lock@1",
    rows: [
      { path: "src/a.ts", sha256: a, role: "producer", provenance_class: "reviewed", verification_boundary: "static" },
      { path: "src/b.ts", sha256: b, role: "consumer", provenance_class: "reviewed", verification_boundary: "static" },
    ],
    edges: [{ consumer: "src/b.ts", producer: "src/a.ts", evidence: "from './a.js'" }],
  };
  const content = manifestContentDigest(manifest);
  const template = { manifest: { path: "manifest.json", sha256: sha256(canonical(manifest)), content_sha256: content } };
  manifest.__path = "manifest.json";
  manifest.__sha256 = template.manifest.sha256;
  return { root, manifest, template, a, b };
}

/** 与验证器同款的规范 JSON（测试自己算一遍清单的字节摘要）。 */
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonical(entry)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
}

/** 把清单与模板重新绑定到当前内容（模拟「重新生成模板」）。 */
function rebind(manifest, template) {
  template.manifest.content_sha256 = manifestContentDigest(manifest);
  template.manifest.sha256 = sha256(canonical(manifest));
  manifest.__sha256 = template.manifest.sha256;
}

const results = [];
function scenario(name, fn) {
  try { fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

// 1) 成功分支
scenario("success: every row matches and every edge is real", () => {
  const { root, manifest, template } = fixture();
  const result = verifyRoot({ manifest, template, root });
  assert.deepEqual(result.failures, []);
  assert.equal(result.ok, true);
});

// 2) 删项
scenario("deleted row: a locked file that is gone is refused", () => {
  const { root, manifest, template } = fixture();
  rmSync(join(root, "src/a.ts"));
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("MISSING_ROW:") && f.includes("src/a.ts")));
});

// 3) 加项（清单多一行，模板未重绑）
scenario("added row: a row the template does not bind is refused", () => {
  const { root, manifest, template } = fixture();
  const extra = write(root, "src/c.ts", "export const C = 3;\n");
  manifest.rows.push({ path: "src/c.ts", sha256: extra, role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("TEMPLATE_MANIFEST_CONTENT_MISMATCH:")));
});

// 3b) 加项 + 重新绑定 ⇒ 行集跟着清单走，绝不按行数断言
scenario("added row re-bound: the row set comes from the manifest, never from a hardcoded count", () => {
  const { root, manifest, template } = fixture();
  const extra = write(root, "src/c.ts", "export const C = 3;\n");
  manifest.rows.push({ path: "src/c.ts", sha256: extra, role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  rebind(manifest, template);
  const result = verifyRoot({ manifest, template, root });
  assert.deepEqual(result.failures, []);
});

// 4) 错摘要
scenario("wrong digest: a locked file whose bytes changed is refused", () => {
  const { root, manifest, template } = fixture();
  write(root, "src/a.ts", "export const A = 2;\n");
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("DIGEST_MISMATCH:") && f.includes("src/a.ts")));
});

// 5) 重复路径（同一路径写两次）
scenario("duplicate path: the same path twice is refused", () => {
  const { root, manifest, template } = fixture();
  manifest.rows.push({ ...manifest.rows[0] });
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("DUPLICATE_PATH:")));
});

// 5b) 重复路径（**规范化之后**才重复：`src/a.ts` 与 `./src/a.ts`）
scenario("duplicate path after normalization: two spellings of one path are refused", () => {
  const { root, manifest, template } = fixture();
  manifest.rows.push({ ...manifest.rows[0], path: "./src/a.ts" });
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("DUPLICATE_PATH:") && f.includes("src/a.ts")));
  assert.equal(normalizeRelativePath("./src/a.ts"), "src/a.ts");
});

// 6) 路径越界
scenario("path escape: a row outside the source root is refused", () => {
  const { root, manifest, template } = fixture();
  manifest.rows.push({ path: "../outside.ts", sha256: "0".repeat(64), role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("PATH_ESCAPE:")));
  assert.equal(pathEscapes(root, "../outside.ts"), true);
  assert.equal(pathEscapes(root, "/etc/passwd"), true);
  assert.equal(pathEscapes(root, "src/a.ts"), false);
});

// 6b) 符号链接越界：真实路径落在根外 ⇒ 在读取之前就被拒
scenario("symlink escape: a row whose real path leaves the root is refused", () => {
  const { root, manifest, template } = fixture();
  const outside = workspace();
  writeFileSync(join(outside, "secret.ts"), "export const S = 1;\n");
  symlinkSync(join(outside, "secret.ts"), join(root, "src", "link.ts"));
  manifest.rows.push({ path: "src/link.ts", sha256: sha256("export const S = 1;\n"), role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  rebind(manifest, template);
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("PATH_ESCAPE:") && f.includes("src/link.ts")));
});

// 7) 实际消费关系
scenario("consumption relation: an edge that is not in the consumer's bytes is refused", () => {
  const { root, manifest, template } = fixture();
  manifest.edges.push({ consumer: "src/a.ts", producer: "src/b.ts", evidence: "from './b.js'" });
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("EDGE_NOT_FOUND:") && f.includes("src/a.ts->src/b.ts")));
});

// 8) fail closed：行缺 sha256
scenario("missing field: a row without a digest is refused, not skipped", () => {
  const { root, manifest, template } = fixture();
  manifest.rows.push({ path: "src/c.ts", role: "producer", provenance_class: "reviewed", verification_boundary: "static" });
  rebind(manifest, template);
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("MALFORMED_ROW:") && f.includes("sha256")));
});

// 9) fail closed：模板缺绑定字段
scenario("missing field: a template without a binding field is refused", () => {
  const { root, manifest, template } = fixture();
  delete template.manifest.content_sha256;
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("TEMPLATE_BINDING_FIELD_MISSING:content_sha256")));
});

// 10) fail closed：边的 evidence 为空
scenario("empty evidence: an edge without evidence is refused", () => {
  const { root, manifest, template } = fixture();
  manifest.edges.push({ consumer: "src/b.ts", producer: "src/a.ts", evidence: "" });
  rebind(manifest, template);
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("EDGE_FIELD_MISSING:") && f.includes("evidence")));
});

// 11) fail closed：边的端点没有被锁定
scenario("unlocked endpoint: an edge whose endpoint is not a locked row is refused", () => {
  const { root, manifest, template } = fixture();
  manifest.edges.push({ consumer: "src/ghost.ts", producer: "src/a.ts", evidence: "from './a.js'" });
  rebind(manifest, template);
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("EDGE_CONSUMER_NOT_LOCKED:src/ghost.ts")));
});

// 12) fail closed：清单没有行
scenario("empty manifest: a manifest with no rows is refused", () => {
  const { root, manifest, template } = fixture();
  manifest.rows = [];
  rebind(manifest, template);
  const result = verifyRoot({ manifest, template, root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("MANIFEST_ROWS_MISSING")));
});

for (const dir of dirs) rmSync(dir, { recursive: true, force: true });

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
