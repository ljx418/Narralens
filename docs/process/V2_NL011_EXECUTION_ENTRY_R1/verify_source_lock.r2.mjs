#!/usr/bin/env node
/**
 * NL-011 · 执行来源模板的轻量只读验证器 · **R2**（候选工具）
 *
 * R2 = 闭包独审 R1 的四项修订（一份工作包：四项修复 + 新执行入口适配）：
 *   MAJOR-1 `--template` **强制且必填**：缺省或缺值 ⇒ 用法错误 exit 2，不再静默降级判绿；
 *   MINOR-1 边集为**空**即拒（`MANIFEST_EDGES_MISSING`），与行集同理；
 *   MINOR-2 模板的清单路径**从模板所在目录解析**，并核对**完整实际路径**（不再只比 basename）；
 *   MINOR-3 POSIX 下**明确拒绝** Windows 盘符形式与 UNC 形式的来源行。
 *
 * WHAT THIS IS
 *   它是 R7 §4.6 / N-00c / N-10 那种「把 28 行写死在命令里」的做法��替身：
 *   **行集完全来自清单文件**，模板只绑定清单的**内容与 SHA**。
 *   于是「清单变了」与「命令里的行数变了」是同一件事，不会再出现
 *   「锁了 33 行、执行仍按 28 行断言」这种漂移（R9 独审 BLOCKER-01）。
 *
 * WHAT THIS IS NOT
 *   它**不是**冻结锁，**不是**授权，**不是**执行窗口的入口。
 *   它**只读**：它打开文件、算摘要、做字符串比对，从不写入、不改库、不启动进程、
 *   不执行候选里的任何命令。它**不会**执行清单里的任何一行。
 *
 * FAIL CLOSED（这是本工具的第一原则）
 *   缺什么就**拒绝**，不猜、不跳过、不当成通过：
 *     · 清单缺字段、行缺 `sha256`、模板缺绑定字段 ⇒ 拒绝；
 *     · 边的 `evidence` 为空 ⇒ 拒绝（空串会匹配任意文本，等于没有证据）；
 *     · 边的两端**必须都在清单里**（已被锁定）⇒ 否则拒绝；
 *     · 路径先规范化再比较：同一路径的两种写法算重复；越界、绝对路径、
 *       符号链接指向根外 ⇒ 拒绝，且**先确认在根内再读取**；
 *     · 缺文件、摘要不符 ⇒ 拒绝。
 *   换句话说：**只有全部齐全且逐项相符，才算通过**。
 *
 * HOW IT IS USED LATER（接入口，见模板候选的 `integration` 节）
 *   N-00（复制模板进证据目录）  →  本验证器的 `--manifest/--template` 模式
 *   N-10（source/CAND/PREP 三方摘要对账）  →  本验证器的 `--root` 换三次
 *   （source 根一次、CAND 根一次、PREP 根一次），三次的**行集相同**、
 *   **摘要各自独立**，任一不一致即非零退出。
 *
 * EXIT CODES
 *   0  全部通过
 *   1  有失败项（逐项打印，机器可读前缀）
 *   2  用法错误 / 清单或模板读不出来
 *
 * 本工具不硬编码任何行数、任何路径、任何摘要。
 */

import { createHash } from "node:crypto";
import { readFileSync, existsSync, statSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** 内部标记：不算进内容摘要。 */
const INTERNAL_KEYS = new Set(["__path", "__sha256"]);

/** 行必须具备的字段（缺一即拒绝）。 */
const REQUIRED_ROW_FIELDS = ["path", "sha256", "role", "provenance_class", "verification_boundary"];
/** 边必须具备的字段（缺一即拒绝）。 */
const REQUIRED_EDGE_FIELDS = ["consumer", "producer", "evidence"];

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const HEX64 = /^[0-9a-f]{64}$/;

/** 规范 JSON：键排序、无多余空白 —— 与清单里 content_sha256 的算法一致。 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

/**
 * 清单的内容摘要：覆盖**行集与边集的全部字段**（内部标记除外）。
 *
 * 覆盖全部字段是故意的：只摘要一个字段子集，会留下「改一个未被摘要的字段
 * 而绑定仍然成立」的口子。字段一改，绑定就断。
 */
export function manifestContentDigest(manifest) {
  const strip = (entry) => {
    const picked = {};
    for (const key of Object.keys(entry).sort()) {
      if (INTERNAL_KEYS.has(key)) continue;
      picked[key] = entry[key];
    }
    return picked;
  };
  const rows = (manifest.rows ?? []).map(strip)
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const edges = (manifest.edges ?? []).map(strip)
    .sort((a, b) => canonicalJson(a) < canonicalJson(b) ? -1 : canonicalJson(a) > canonicalJson(b) ? 1 : 0);
  return sha256(canonicalJson({ rows, edges }));
}

/** 把一个相对路径规范成清单里应当使用的形式（去重复斜杠、去 `.`）。 */
export function normalizeRelativePath(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const slashed = trimmed.replace(/\\/g, "/");
  // POSIX 下 isAbsolute("C:\\…") 为假、slashed 也不以 "/" 开头 ⇒ 盘符形式会被当成相对路径。
  // 这里**明确**把盘符形式与 UNC 形式判为绝对路径：它们不是本仓库里的相对路径。
  const windowsDrive = /^[A-Za-z]:[/\\]/.test(trimmed);
  const unc = /^\\\\/.test(trimmed);
  if (isAbsolute(trimmed) || slashed.startsWith("/") || windowsDrive || unc) return null;
  const parts = [];
  for (const part of slashed.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  if (parts.length === 0) return null;
  return parts.join("/");
}

/** 一个相对路径是否安全地落在 root 之内（不允许绝对路径、不允许越界）。 */
export function pathEscapes(root, relativePath) {
  const normalized = normalizeRelativePath(relativePath);
  if (normalized === null) return true;
  const target = resolve(root, normalized);
  const inside = relative(resolve(root), target);
  return inside.startsWith("..") || isAbsolute(inside);
}

/**
 * 目标文件的**真实路径**是否仍在 root 之内（符号链接越界防护）。
 *
 * 先确认在根内再读取：这一步发生在读字节之前。
 */
export function realPathEscapes(root, relativePath) {
  const normalized = normalizeRelativePath(relativePath);
  if (normalized === null) return true;
  const target = resolve(root, normalized);
  let real;
  try { real = realpathSync(target); } catch { return false; }   // 不存在：由存在性检查去报
  const inside = relative(realpathSync(resolve(root)), real);
  return inside.startsWith("..") || isAbsolute(inside);
}

/**
 * 验证一个来源根是否与清单相符。
 *
 * 返回逐项结果；**不抛错、不写入**。`failures` 为空即通过。
 */
export function verifyRoot({ manifest, template, root }) {
  const failures = [];
  const notes = [];
  const resolvedRoot = resolve(root);

  // 0) 清单本身的形状：缺什么即拒绝。
  if (!manifest || typeof manifest !== "object") {
    return { ok: false, failures: ["MANIFEST_MALFORMED"], notes };
  }
  if (!Array.isArray(manifest.rows) || manifest.rows.length === 0) {
    failures.push("MANIFEST_ROWS_MISSING");
  }
  if (!Array.isArray(manifest.edges) || manifest.edges.length === 0) {
    // 边集为空即拒：一份「有行、没边」的清单正是 R9 独审 §5.1 复现的旧形状。
    failures.push("MANIFEST_EDGES_MISSING");
  }
  const rows = Array.isArray(manifest.rows) ? manifest.rows : [];
  const edges = Array.isArray(manifest.edges) ? manifest.edges : [];

  // 1) 模板 ↔ 清单的绑定：路径、SHA、内容摘要三者都要在，且都要对上。
  if (template && template.manifest) {
    const binding = template.manifest;
    for (const field of ["path", "sha256", "content_sha256"]) {
      if (typeof binding[field] !== "string" || binding[field].trim().length === 0) {
        failures.push(`TEMPLATE_BINDING_FIELD_MISSING:${field}`);
      }
    }
    if (typeof binding.path === "string" && binding.path.trim().length > 0) {
      // 模板的清单路径**从模板所在目录解析**，并与实际清单的**完整路径**核对。
      // 不再只比 basename：同名、放在别处的清单副本不是同一份清单。
      const templateDir = template.__dir ?? "";
      const expected = templateDir === "" ? "" : resolve(templateDir, binding.path.trim());
      const actual = manifest.__path ?? "";
      const samePath = expected !== "" && actual !== "" && resolve(actual) === expected;
      if (!samePath) {
        failures.push(`TEMPLATE_MANIFEST_PATH_MISMATCH:${expected || binding.path}!=${actual || "?"}`);
      }
    }
    if (typeof binding.sha256 === "string" && binding.sha256.trim().length > 0) {
      if (!HEX64.test(binding.sha256)) failures.push(`TEMPLATE_BINDING_SHA_MALFORMED:${binding.sha256}`);
      else if (binding.sha256 !== manifest.__sha256) {
        failures.push(`TEMPLATE_MANIFEST_SHA_MISMATCH:${manifest.__sha256 ?? "?"}!=${binding.sha256}`);
      }
    }
    const content = manifestContentDigest(manifest);
    if (typeof binding.content_sha256 === "string" && binding.content_sha256.trim().length > 0) {
      if (!HEX64.test(binding.content_sha256)) failures.push(`TEMPLATE_BINDING_CONTENT_SHA_MALFORMED:${binding.content_sha256}`);
      else if (binding.content_sha256 !== content) {
        failures.push(`TEMPLATE_MANIFEST_CONTENT_MISMATCH:${content}!=${binding.content_sha256}`);
      }
    }
    notes.push(`manifest_content_sha256=${content}`);
  } else if (template !== null && template !== undefined) {
    failures.push("TEMPLATE_MANIFEST_BINDING_MISSING");
  }

  // 2) 行：字段齐全、路径规范且唯一、文件在根内且字节相符。
  const seen = new Map();
  const duplicates = [];
  const malformedRows = [];
  const escaped = [];
  const missing = [];
  const mismatched = [];
  const lockedPaths = new Set();
  for (const row of rows) {
    if (!row || typeof row !== "object") { malformedRows.push("row-not-an-object"); continue; }
    const absent = REQUIRED_ROW_FIELDS.filter((field) =>
      typeof row[field] !== "string" || row[field].trim().length === 0);
    if (absent.length > 0) { malformedRows.push(`${row.path ?? "?"}:${absent.join("+")}`); continue; }
    if (!HEX64.test(row.sha256)) { malformedRows.push(`${row.path}:sha256-not-64-hex`); continue; }
    const normalized = normalizeRelativePath(row.path);
    if (normalized === null) { escaped.push(String(row.path)); continue; }
    if (seen.has(normalized)) duplicates.push(normalized);
    else { seen.set(normalized, row); lockedPaths.add(normalized); }
  }
  if (malformedRows.length > 0) failures.push(`MALFORMED_ROW:${malformedRows.join(",")}`);
  if (duplicates.length > 0) failures.push(`DUPLICATE_PATH:${[...new Set(duplicates)].join(",")}`);
  if (escaped.length > 0) failures.push(`PATH_ESCAPE:${escaped.join(",")}`);

  for (const [normalized, row] of seen) {
    if (pathEscapes(resolvedRoot, normalized)) { escaped.push(normalized); continue; }
    const target = join(resolvedRoot, normalized);
    if (!existsSync(target) || !statSync(target).isFile()) { missing.push(normalized); continue; }
    if (realPathEscapes(resolvedRoot, normalized)) { escaped.push(normalized); continue; }
    const digest = sha256(readFileSync(target));
    if (digest !== row.sha256) mismatched.push(`${normalized}:${digest}!=${row.sha256}`);
  }
  if (escaped.length > 0) failures.push(`PATH_ESCAPE:${[...new Set(escaped)].join(",")}`);
  if (missing.length > 0) failures.push(`MISSING_ROW:${missing.join(",")}`);
  if (mismatched.length > 0) failures.push(`DIGEST_MISMATCH:${mismatched.join(",")}`);

  // 3) 边：字段齐全、证据非空、两端都被锁定、且引用真的在消费者字节里。
  const edgeProblems = [];
  for (const edge of edges) {
    if (!edge || typeof edge !== "object") { edgeProblems.push("EDGE_NOT_AN_OBJECT"); continue; }
    const absent = REQUIRED_EDGE_FIELDS.filter((field) =>
      typeof edge[field] !== "string" || edge[field].trim().length === 0);
    if (absent.length > 0) { edgeProblems.push(`EDGE_FIELD_MISSING:${absent.join("+")}`); continue; }
    if (edge.evidence.trim().length === 0) { edgeProblems.push(`EDGE_EVIDENCE_EMPTY:${edge.consumer}`); continue; }
    const consumer = normalizeRelativePath(edge.consumer);
    const producer = normalizeRelativePath(edge.producer);
    if (consumer === null || producer === null) {
      edgeProblems.push(`EDGE_PATH_MALFORMED:${edge.consumer}->${edge.producer}`); continue;
    }
    if (!lockedPaths.has(consumer)) { edgeProblems.push(`EDGE_CONSUMER_NOT_LOCKED:${consumer}`); continue; }
    if (!lockedPaths.has(producer)) { edgeProblems.push(`EDGE_PRODUCER_NOT_LOCKED:${producer}`); continue; }
    const consumerPath = join(resolvedRoot, consumer);
    if (!existsSync(consumerPath) || !statSync(consumerPath).isFile()) {
      edgeProblems.push(`EDGE_CONSUMER_MISSING:${consumer}`); continue;
    }
    if (realPathEscapes(resolvedRoot, consumer)) {
      edgeProblems.push(`EDGE_CONSUMER_OUTSIDE_ROOT:${consumer}`); continue;
    }
    const text = readFileSync(consumerPath, "utf8");
    if (!text.includes(edge.evidence)) {
      edgeProblems.push(`EDGE_NOT_FOUND:${consumer}->${producer}:${edge.evidence}`);
    }
  }
  if (edgeProblems.length > 0) failures.push(...edgeProblems);

  notes.push(`rows=${rows.length} locked=${lockedPaths.size} edges=${edges.length} root=${resolvedRoot}`);
  return { ok: failures.length === 0, failures, notes };
}

/** 命令行入口：只读。导出以便离线测试直接断言它的退出码。 */
export function main(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) args[key] = true;
    else { args[key] = next; index += 1; }
  }
  // `--template` **必填**：R2 起，模板绑定不再是可选的降级路径。
  // 缺省、缺值、错位（值被下一个 --flag 顶掉）都是用法错误 exit 2，不是「未绑定但通过」。
  if (!args.manifest || !args.root || !args.template || args.template === true) {
    console.error("usage: verify_source_lock.mjs --manifest <manifest.json> --template <template.json> --root <source-root>");
    console.error("the template binding is MANDATORY: --template is required and must carry a path");
    return 2;
  }
  const manifestBytes = readFileSync(args.manifest);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  manifest.__path = args.manifest;
  manifest.__sha256 = sha256(manifestBytes);
  const templatePath = resolve(args.template);
  const template = JSON.parse(readFileSync(templatePath, "utf8"));
  template.__dir = dirname(templatePath);
  template.__path = templatePath;
  const result = verifyRoot({ manifest, template, root: resolve(args.root) });
  for (const note of result.notes) console.log(`note ${note}`);
  for (const failure of result.failures) console.log(`FAIL ${failure}`);
  console.log(result.ok ? "OK source lock verified" : `NOT_OK ${result.failures.length} failure(s)`);
  return result.ok ? 0 : 1;
}

// CLI 判定用标准 URL 转换（路径含空格或在 Windows 上时，字符串拼接会判错）。
const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  process.exit(main(process.argv.slice(2)));
}
