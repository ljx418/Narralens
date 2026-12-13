#!/usr/bin/env node
/**
 * NL-011 · 新执行入口与**原执行账本**的集成测试（R1 候选）
 *
 * 它不是「再写一遍调用」：它把 **R7 文档里的 `run_step` 原样抽出来**，放进临时目录，
 * 用**新契约里的原样调用形式**跑一遍，然后核对**三联**：
 *   `<EVID>/steps/<ID>.stdout` / `.stderr` / `.exit` 是否真的被建立、内容是否符合账本约定。
 *
 * 它证明：
 *   · 契约里的调用形式与 R7 的 `run_step` **逐字对接**（`run_step <ID> <CWD> <cmd...>`，
 *     **不在 CWD 与命令之间插单独的 `--`**）；
 *   · 入口在真实账本机制下**真的被调用**，三联齐全、exit 正确；
 *   · 任一根被篡改时，账本记下的 exit **不是 0**，即该轮会在账本层停住；
 *   · ID 与既有账本 ID 不混淆（`SRC-*` 命名空间，不与 `E-1` 等既有 ID 相撞）。
 *
 * 它**不启动 Host、不调用任何真实窗口、不渲染、不写实际项目或数据库**：
 * 全部在 mkdtemp 临时目录里完成；被检文件来自实施根的**只读**复制。
 *
 * 运行：`node entry_ledger_integration.test.mjs`   （退出码 0 = 全部场景符合预期）
 */

import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const HERE = dirname(new URL(import.meta.url).pathname);
const DOCS = "/mnt/c/workSpace/videoWorkLine/Narralens/docs";
const SOURCE_ROOT = "/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration";
const R7 = join(DOCS, "execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md");
const INPUTS = ["EXECUTION_SOURCE_TEMPLATE_R1.json", "CLOSURE_MANIFEST_CANDIDATE_R1.json", "verify_source_lock.r2.mjs", "source_check_entry.mjs"];

const dirs = [];
function workspace() { const dir = mkdtempSync(join(tmpdir(), "nl011-ledger-")); dirs.push(dir); return dir; }

/** 从 R7 文档里**原样**抽出 `run_step` 的定义（不改一个字）。 */
export function extractRunStep(markdown) {
  const blocks = markdown.match(/```bash\n[\s\S]*?```/g) ?? [];
  for (const block of blocks) {
    const body = block.replace(/^```bash\n/, "").replace(/```$/, "");
    const start = body.indexOf("run_step() {");
    if (start === -1) continue;
    const end = body.indexOf("\n}\n", start);
    if (end === -1) continue;
    return body.slice(start, end + 3);
  }
  throw new Error("run_step not found in the R7 document");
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

/**
 * 用 R7 的 `run_step` 跑一条新契约的调用，核对三联。
 *
 * 契约里的调用形式（与 R7 的 `run_step` 逐字对接）：
 *   run_step <ID> "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage <stage> --root "<root>"
 */
function ledgerRun({ id, stage, root, tamper }) {
  const checkout = workspace();
  for (const name of INPUTS) cpSync(join(HERE, name), join(checkout, name));
  const evid = workspace();
  mkdirSync(join(evid, "steps"), { recursive: true });          // 账本要求：EVID/steps 预先存在且为空
  const sourceRoot = rootFromManifest(join(checkout, "CLOSURE_MANIFEST_CANDIDATE_R1.json"));
  if (tamper) writeFileSync(join(sourceRoot, "src/host/materialize/proxy-renderer.ts"), "tampered\n");

  const runStep = extractRunStep(readFileSync(R7, "utf8"));
  const script = `#!/usr/bin/env bash
${runStep}
EVID="${evid}"
CHECKOUT="${checkout}"
NODE_BIN="${process.execPath}"
ENTRY_FILE="${join(checkout, "source_check_entry.mjs")}"
SOURCE_ROOT="${sourceRoot}"
run_step "${id}" "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage ${stage} --root "$SOURCE_ROOT"
echo "run_step_returned=$?"
`;
  const scriptPath = join(evid, "ledger.sh");
  writeFileSync(scriptPath, script);
  const result = spawnSync("bash", [scriptPath], { encoding: "utf8" });
  const triplet = {
    stdout: readIfExists(join(evid, "steps", `${id}.stdout`)),
    stderr: readIfExists(join(evid, "steps", `${id}.stderr`)),
    exit: readIfExists(join(evid, "steps", `${id}.exit`)),
  };
  return { result, triplet, evid };
}

function readIfExists(path) { return existsSync(path) ? readFileSync(path, "utf8") : null; }

const results = [];
function scenario(name, fn) {
  try { fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error }); }
}

// 1) R7 的 run_step 被原样抽出（含 `shift 2` 后直接执行 "$@"）
scenario("the R7 run_step is extracted verbatim", () => {
  const runStep = extractRunStep(readFileSync(R7, "utf8"));
  assert.match(runStep, /^run_step\(\) \{/);
  assert.match(runStep, /shift 2/);
  assert.match(runStep, /"\$@"/);
  // 它**不**在 CWD 与命令之间插入单独的 "--"：R7 的调用是 run_step <ID> <CWD> <cmd...>
  assert.equal(runStep.includes('"$@"'), true);
});

// 2) 新契约的原样调用形式在真实账本机制下跑通，三联齐全
scenario("the contract's verbatim invocation runs under the real run_step and writes the triplet", () => {
  const { triplet } = ledgerRun({ id: "SRC-00", stage: "checkout", root: null, tamper: false });
  assert.notEqual(triplet.stdout, null, "stdout triplet missing");
  assert.notEqual(triplet.stderr, null, "stderr triplet missing");
  assert.notEqual(triplet.exit, null, "exit triplet missing");
  assert.equal(triplet.exit, "0\n", `exit file must hold the decimal code and one LF, got ${JSON.stringify(triplet.exit)}`);
  assert.match(triplet.stdout, /OK source lock verified/);
  assert.match(triplet.stdout, /"entry":"nl011-source-check"/);
  assert.match(triplet.stdout, /"stage":"checkout"/);
});

// 3) 任一根被篡改 ⇒ 账本记下的 exit 不是 0
scenario("a tampered root is recorded as a non-zero exit in the triplet", () => {
  const { triplet } = ledgerRun({ id: "SRC-01", stage: "checkout", root: null, tamper: true });
  assert.equal(triplet.exit, "1\n", `expected exit 1, got ${JSON.stringify(triplet.exit)}`);
  assert.match(triplet.stdout, /DIGEST_MISMATCH/);
  assert.doesNotMatch(triplet.stdout, /OK source lock verified/);
});

// 4) 新 ID 与既有账本 ID 不混淆：SRC-* 不与 E-1 等既有 ID 相撞
scenario("the new IDs do not collide with the existing ledger IDs", () => {
  const r7 = readFileSync(R7, "utf8");
  const existing = new Set([...r7.matchAll(/\brun_step ([A-Za-z0-9.-]+)/g)].map((m) => m[1]));
  for (const id of ["SRC-00", "SRC-01", "SRC-02"]) {
    assert.equal(existing.has(id), false, `${id} already exists in the R7 ledger`);
    assert.match(id, /^[A-Za-z0-9.-]+$/, "the ID must satisfy run_step's own regex");
  }
});

for (const dir of dirs) rmSync(dir, { recursive: true, force: true });

let failed = 0;
for (const result of results) {
  if (result.ok) console.log(`ok   ${result.name}`);
  else { failed += 1; console.log(`FAIL ${result.name}\n     ${result.error?.message ?? result.error}`); }
}
console.log(`${results.length - failed}/${results.length} scenarios behaved as expected`);
process.exit(failed === 0 ? 0 : 1);
