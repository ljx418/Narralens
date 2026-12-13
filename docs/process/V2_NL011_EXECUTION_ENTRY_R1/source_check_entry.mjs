#!/usr/bin/env node
/**
 * NL-011 · **新执行入口**：来源校验的具名阶段调用（R1 候选）
 *
 * 它是什么
 *   R7 §6.3 的 **N-00a…N-00d**（模板复制/哈希/建执行锁/哈希）与 **N-10**（三根字节闭包）
 *   把「28 行」写死在断言里；那正是 R9 独审 BLOCKER-01 的漂移来源。
 *   本入口是它们的**替换物**：它用**同一份受审清单**校验 checkout / CAND / PREP 三个根，
 *   **清单是行数的唯一来源**，入口自己不写任何行数。
 *
 *   它**不**替换 N-11 / N-12 / N-13（工具采集与授权顺序保持原样）。
 *
 * 它做什么（顺序是契约）
 *   1. **先核对冻结字节，再加载任何东西**：模板、清单、验证器三者的 SHA-256 与
 *      MAIN 冻结的字节表逐位比对；**不比对就不加载、不执行**。
 *   2. 三个输入都从**本入口所在目录**按**精确相对路径**解析；越界即拒。
 *      摘要校验覆盖输入的**全部字节**。
 *   3. 阶段根必须已存在（checkout 现在就有；CAND/PREP 在 A-2 之后才有）——
 *      **每个阶段在对应根存在后单独调用一次**。
 *   4. 调用验证器（`verify_source_lock.r2.mjs`），把它的 stdout/stderr 原样透出，
 *      并把它的退出码作为本入口的退出码。
 *
 * 它不是什么
 *   · **不是**授权：它只是执行窗口里的一条命令；没有具名授权就不得调用。
 *   · **不是**新基础设施：它不创建目录、不改库、不启动 Host、不渲染。
 *   · **不**改写 R7/R8/R9 历史：R7 是已审历史，本入口只**替代**其中五条命令的调用。
 *   · **不**断言行数：**行集只有清单一个来源**。
 *
 * 用法
 *   node source_check_entry.mjs --stage <checkout|cand|prep> --root <绝对路径>
 *   （由执行账本以 `run_step <ID> "$CHECKOUT" -- node <本入口> --stage … --root …` 调用；
 *     stdout/stderr/退出码由账本的 run_step 记入 `<EVID>/steps/<ID>.{stdout,stderr,exit}`。）
 *
 * 退出码
 *   0  该阶段全部通过
 *   1  验证器返回非零（该根的字节与清单不符）
 *   2  用法错误（缺参数、参数无效、阶段名未知）
 *   3  冻结字节不符（模板/清单/验证器与 MAIN 冻结表不一致）——**在加载前**就退出
 *   4  输入文件缺失或异常（模板/清单/验证器读不出来）
 *   5  阶段根缺失或不是目录
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

/** MAIN 冻结的输入字节表（相对本入口所在目录的**精确**文件名）。 */
export const FROZEN_INPUTS = Object.freeze({
  "EXECUTION_SOURCE_TEMPLATE_R1.json": "281d58eb1f3d9d224ccdba04929adf16ba63cb2a9ec279863e60e2a2a6a43de1",
  "CLOSURE_MANIFEST_CANDIDATE_R1.json": "26ae65b5d3d1f94fb0b6d297d058e0460cfb0d7d09a17c31669a08ec4ac2cd4f",
  "verify_source_lock.r2.mjs": "1106c118760b14f94f898f2fda97ce474a5bc7a2d7cb501bdfce2b2123cdb751",
});

/** 本入口所在目录 —— 三个输入都从这里按精确相对路径解析。 */
const HERE = dirname(fileURLToPath(import.meta.url));

/** 阶段名：每个阶段在对应根存在后单独调用。 */
export const STAGES = Object.freeze(["checkout", "cand", "prep"]);

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

/** 解析参数：缺值、错位、布尔值都记成 undefined（由调用方判缺）。 */
export function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) args[key] = true;
    else { args[key] = next; index += 1; }
  }
  return args;
}

/**
 * 在入口目录内按精确文件名解析一个输入；越界即拒。
 *
 * 包含关系用 `path.relative` 判定，**不**用字符串前缀拼接：
 * `HERE + "/"` 在 Windows 上不是分隔符，在 POSIX 上也会把同名前缀目录误判为在内。
 */
function resolveInput(name) {
  if (name.includes("/") || name.includes("\\") || name === "." || name === "..") return null;
  const target = resolve(HERE, name);
  const inside = relative(resolve(HERE), target);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) return null;
  return target;
}

/**
 * 入口主体。
 *
 * 返回退出码；**不抛错**（除参数完全不可用外），以便账本把失败也记成三联。
 */
export function run(argv, { spawn = spawnSync } = {}) {
  const args = parseArgs(argv);
  // 只认 --stage 与 --root：入口**没有**清单/模板参数，因此无法被指向别处的清单。
  const unknown = Object.keys(args).filter((key) => key !== "stage" && key !== "root");
  if (unknown.length > 0) {
    console.error(`usage: source_check_entry.mjs --stage <${STAGES.join("|")}> --root <absolute path>`);
    console.error(`unknown argument(s): ${unknown.join(",")} — the manifest and the template are fixed inside this entry's own directory`);
    return 2;
  }
  const stage = args.stage;
  const root = args.root;
  if (typeof stage !== "string" || !STAGES.includes(stage)) {
    console.error(`usage: source_check_entry.mjs --stage <${STAGES.join("|")}> --root <absolute path>`);
    return 2;
  }
  if (typeof root !== "string" || root.length === 0 || !isAbsolute(root)) {
    console.error("the stage root must be given as an ABSOLUTE path");
    return 2;
  }

  // 1) 先核对冻结字节，再加载任何东西。
  const resolved = {};
  for (const [name, expected] of Object.entries(FROZEN_INPUTS)) {
    const target = resolveInput(name);
    if (target === null) { console.error(`FROZEN_INPUT_PATH_INVALID:${name}`); return 3; }
    if (!existsSync(target) || !statSync(target).isFile()) {
      console.error(`FROZEN_INPUT_MISSING:${name}`);
      return 4;
    }
    const bytes = readFileSync(target);
    const digest = sha256(bytes);
    if (digest !== expected) {
      console.error(`FROZEN_INPUT_SHA_MISMATCH:${name}:${digest}!=${expected}`);
      return 3;
    }
    resolved[name] = target;
  }

  // 2) 阶段根必须已经存在。
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    console.error(`STAGE_ROOT_MISSING:${stage}:${root}`);
    return 5;
  }

  // 3) 调用验证器（模板与清单都按绝对路径传；验证器自己再解析一次绑定）。
  const verifier = resolved["verify_source_lock.r2.mjs"];
  const result = spawn(process.execPath, [
    verifier,
    "--manifest", resolved["CLOSURE_MANIFEST_CANDIDATE_R1.json"],
    "--template", resolved["EXECUTION_SOURCE_TEMPLATE_R1.json"],
    "--root", root,
  ], { encoding: "utf8" });
  if (result.error) {
    console.error(`VERIFIER_SPAWN_FAILED:${String(result.error)}`);
    return 4;
  }
  if (typeof result.stdout === "string" && result.stdout.length > 0) process.stdout.write(result.stdout);
  if (typeof result.stderr === "string" && result.stderr.length > 0) process.stderr.write(result.stderr);
  const code = typeof result.status === "number" ? result.status : 4;
  console.log(JSON.stringify({
    entry: "nl011-source-check",
    stage,
    root,
    manifest_sha256: FROZEN_INPUTS["CLOSURE_MANIFEST_CANDIDATE_R1.json"],
    template_sha256: FROZEN_INPUTS["EXECUTION_SOURCE_TEMPLATE_R1.json"],
    verifier_sha256: FROZEN_INPUTS["verify_source_lock.r2.mjs"],
    verifier_exit: code,
  }));
  return code;
}

// CLI 判定用标准 URL 转换：路径里有空格、在 Windows 上、或 argv[1] 是相对路径时，
// 字符串拼接的 `file://${argv[1]}` 都会判错，从而**静默地什么都不做**。
const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  process.exit(run(process.argv.slice(2)));
}
