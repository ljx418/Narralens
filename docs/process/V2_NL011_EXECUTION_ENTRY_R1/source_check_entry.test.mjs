#!/usr/bin/env node
/**
 * NL-011 · **新执行入口**的离线场景测试（R1 候选）
 *
 * 它证明四件事：
 *   1. 入口**真的调用**验证器（验证器的输出出现在入口的 stdout 里）；
 *   2. **换清单时不靠固定数量**（清单行数变了、重绑了模板、冻结表同步更新后，入口照样通过）；
 *   3. **三个根里任何一个被篡改都会停**（checkout / cand / prep 各一次）；
 *   4. 绑定是**强制且可证**的：缺模板、模板被换、冻结摘要不符、同名异目录，
 *      一律非零退出，**且不会**出现 "OK source lock verified"。
 *
 * 它**不启动 Host、不调用任何真实窗口、不渲染、不写实际项目或数据库**：
 * 全部在 mkdtemp 临时目录里完成；被检文件来自实施根的**只读**复制。
 *
 * 运行：`node source_check_entry.test.mjs`   （退出码 0 = 全部场景符合预期）
 */

import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { manifestContentDigest } from "./verify_source_lock.r2.mjs";

const HERE = dirname(new URL(import.meta.url).pathname);
const SOURCE_ROOT = "/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration";
const INPUTS = ["EXECUTION_SOURCE_TEMPLATE_R1.json", "CLOSURE_MANIFEST_CANDIDATE_R1.json", "verify_source_lock.r2.mjs", "source_check_entry.mjs"];

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const dirs = [];
function workspace() { const dir = mkdtempSync(join(tmpdir(), "nl011-entry-")); dirs.push(dir); return dir; }

/** 入口的临时副本：输入文件逐字节复制（冻结核对因此通过）。 */
function entryCopy() {
  const dir = workspace();
  for (const name of INPUTS) cpSync(join(HERE, name), join(dir, name));
  return dir;
}

/** 按清单里的行，在临时根里铺出被检文件（只读复制实施根的字节）。 */
function rootFromManifest(manifestPath) {
  const root = workspace();
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  for (const row of manifest.rows) {
    const target = join(root, row.path);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(SOURCE_ROOT, row.path), target);
  }
  return root;
}

function runEntry(entryDir, args) {
  const result = spawnSync(process.execPath, [join(entryDir, "source_check_entry.mjs"), ...args], { encoding: "utf8" });
  return { code: result.status, out: result.stdout ?? "", err: result.stderr ?? "" };
}

const results = [];
function scenario(name, fn) {
  try { fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

// 1) 成功：入口真的调用了验证器
scenario("success: the entry really invokes the verifier", () => {
  const dir = entryCopy();
  const root = rootFromManifest(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
  const result = runEntry(dir, ["--stage", "checkout", "--root", root]);
  assert.equal(result.code, 0, result.out + result.err);
  assert.match(result.out, /OK source lock verified/);          // 验证器自己的输出
  assert.match(result.out, /"entry":"nl011-source-check"/);      // 入口自己的摘要行
  assert.match(result.out, /"verifier_exit":0/);
});

// 2) 三个阶段各自可单独通过（分阶段调用）
scenario("stages: checkout, cand and prep each pass on their own root", () => {
  const dir = entryCopy();
  for (const stage of ["checkout", "cand", "prep"]) {
    const root = rootFromManifest(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
    const result = runEntry(dir, ["--stage", stage, "--root", root]);
    assert.equal(result.code, 0, `${stage}: ${result.out}${result.err}`);
    assert.match(result.out, new RegExp(`"stage":"${stage}"`));
  }
});

// 3) 三个根中任意一个被篡改 ⇒ 停止
for (const stage of ["checkout", "cand", "prep"]) {
  scenario(`tampered ${stage}: a changed byte in that root stops the entry`, () => {
    const dir = entryCopy();
    const root = rootFromManifest(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
    const manifest = JSON.parse(readFileSync(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"), "utf8"));
    const victim = manifest.rows[0].path;
    writeFileSync(join(root, victim), "tampered\n");
    const result = runEntry(dir, ["--stage", stage, "--root", root]);
    assert.equal(result.code, 1, result.out + result.err);
    assert.match(result.out, /DIGEST_MISMATCH/);
    assert.doesNotMatch(result.out, /OK source lock verified/);
  });
}

// 4) 缺模板 ⇒ 退出，且绝不判绿
scenario("missing template: the entry exits and never reports OK", () => {
  const dir = entryCopy();
  rmSync(join(dir, "EXECUTION_SOURCE_TEMPLATE_R1.json"));
  const root = rootFromManifest(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
  const result = runEntry(dir, ["--stage", "checkout", "--root", root]);
  assert.notEqual(result.code, 0);
  assert.doesNotMatch(result.out, /OK source lock verified/);
  assert.match(result.err, /FROZEN_INPUT_MISSING/);
});

// 5) 验证器被换 ⇒ 在加载前就退出
scenario("replaced verifier: the frozen check refuses it before anything is loaded", () => {
  const dir = entryCopy();
  writeFileSync(join(dir, "verify_source_lock.r2.mjs"), "// replaced\n");
  const root = rootFromManifest(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
  const result = runEntry(dir, ["--stage", "checkout", "--root", root]);
  assert.equal(result.code, 3, result.out + result.err);
  assert.match(result.err, /FROZEN_INPUT_SHA_MISMATCH:verify_source_lock\.r2\.mjs/);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

// 6) 冻结摘要写错（清单字节被改）⇒ 退出
scenario("wrong frozen digest: a changed manifest byte is refused against the frozen list", () => {
  const dir = entryCopy();
  const manifestPath = join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.rows[0].role = "tampered role";
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const root = rootFromManifest(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
  const result = runEntry(dir, ["--stage", "checkout", "--root", root]);
  assert.equal(result.code, 3, result.out + result.err);
  assert.match(result.err, /FROZEN_INPUT_SHA_MISMATCH:CLOSURE_MANIFEST_CANDIDATE_R1\.json/);
});

// 7) 换清单不靠固定数量：行数变了、重绑模板、冻结表同步 ⇒ 照样通过
scenario("manifest swap: a different row count still passes when the binding is re-made", () => {
  const dir = entryCopy();
  const manifestPath = join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json");
  const templatePath = join(dir, "EXECUTION_SOURCE_TEMPLATE_R1.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  // 少一行、少一条边：形状变了，但内容摘要与冻结表同步更新后必须仍然通过。
  manifest.rows = manifest.rows.slice(0, manifest.rows.length - 1);
  manifest.edges = manifest.edges.slice(0, manifest.edges.length - 1);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const template = JSON.parse(readFileSync(templatePath, "utf8"));
  template.manifest.sha256 = sha256(readFileSync(manifestPath));
  template.manifest.content_sha256 = manifestContentDigest(manifest);
  writeFileSync(templatePath, JSON.stringify(template, null, 2));
  // 入口的冻结表同步到新的清单与模板字节。
  const entryPath = join(dir, "source_check_entry.mjs");
  const entry = readFileSync(entryPath, "utf8")
    .replace(/"CLOSURE_MANIFEST_CANDIDATE_R1\.json": "[0-9a-f]{64}"/, `"CLOSURE_MANIFEST_CANDIDATE_R1.json": "${sha256(readFileSync(manifestPath))}"`)
    .replace(/"EXECUTION_SOURCE_TEMPLATE_R1\.json": "[0-9a-f]{64}"/, `"EXECUTION_SOURCE_TEMPLATE_R1.json": "${sha256(readFileSync(templatePath))}"`);
  writeFileSync(entryPath, entry);
  const root = rootFromManifest(manifestPath);
  const result = runEntry(dir, ["--stage", "checkout", "--root", root]);
  assert.equal(result.code, 0, result.out + result.err);
  assert.match(result.out, /OK source lock verified/);
});

// 8) 同名异目录：入口**没有**清单参数可指，传入即用法错误
scenario("same-name different-path: the entry has no way to point at another manifest", () => {
  const dir = entryCopy();
  const other = workspace();
  cpSync(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"), join(other, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
  const root = rootFromManifest(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
  const result = runEntry(dir, ["--stage", "checkout", "--root", root, "--manifest", join(other, "CLOSURE_MANIFEST_CANDIDATE_R1.json")]);
  assert.equal(result.code, 2, result.out + result.err);
  assert.doesNotMatch(result.out, /OK source lock verified/);
});

// 9) 阶段根不存在 ⇒ 退出
scenario("missing stage root: the entry exits instead of verifying nothing", () => {
  const dir = entryCopy();
  const result = runEntry(dir, ["--stage", "prep", "--root", join(workspace(), "does-not-exist")]);
  assert.equal(result.code, 5, result.out + result.err);
  assert.match(result.err, /STAGE_ROOT_MISSING/);
});

// 10) 缺阶段 / 阶段名未知 ⇒ 用法错误
scenario("usage: a missing or unknown stage is a usage error", () => {
  const dir = entryCopy();
  const root = workspace();
  assert.equal(runEntry(dir, ["--root", root]).code, 2);
  assert.equal(runEntry(dir, ["--stage", "nope", "--root", root]).code, 2);
  assert.equal(runEntry(dir, ["--stage", "checkout"]).code, 2);
  assert.equal(runEntry(dir, ["--stage", "checkout", "--root", "relative/path"]).code, 2);
});


// 11) 已锁的验证器不使用 PATH、也不依赖外部程序
scenario("locked verifier: it uses no PATH lookup and no external program", () => {
  const source = readFileSync(join(HERE, "verify_source_lock.r2.mjs"), "utf8");
  for (const forbidden of ["child_process", "execFile(", "execSync(", "spawnSync(", "spawn("]) {
    assert.equal(source.includes(forbidden), false, `verifier must not use ${forbidden}`);
  }
  for (const external of ["sha256sum", "python3", "python ", "bash", "ffmpeg", "git "]) {
    assert.equal(source.includes(external), false, `verifier must not shell out to ${external}`);
  }
  // 它只用 node 内置模块：crypto / fs / path / url。
  for (const builtin of ["node:crypto", "node:fs", "node:path", "node:url"]) {
    assert.equal(source.includes(builtin), true, `verifier should use ${builtin}`);
  }
});

// 12) 路径含空格时 CLI 判定仍然成立（跨平台 URL 判定）
scenario("spaces in the path: the entry still runs and still verifies", () => {
  const dir = join(workspace(), "dir with spaces");
  mkdirSync(dir, { recursive: true });
  for (const name of INPUTS) cpSync(join(HERE, name), join(dir, name));
  const root = rootFromManifest(join(dir, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
  const result = runEntry(dir, ["--stage", "checkout", "--root", root]);
  assert.equal(result.code, 0, result.out + result.err);
  assert.match(result.out, /OK source lock verified/);
});

for (const dir of dirs) rmSync(dir, { recursive: true, force: true });

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
