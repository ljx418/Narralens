#!/usr/bin/env node
/**
 * NL-020 · 能力发现与预检取证入口。
 *
 * 用法：
 *   npx tsx skills/narralens/auto-edit/bin/auto-edit-evidence.ts \
 *     --repo-root <仓库根> --out <证据目录>
 *
 * 只读仓库；只写 --out 指定的证据目录，且该目录必须位于
 * <repoRoot>/var/main-transfer/NL-020/ 内。全部场景符合预期时退出码为 0。
 */

import { mkdir, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

import { runEvidenceScenarios } from "../evidence-scenarios.js";

function readArgument(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index < 0) return null;
  const value = process.argv[index + 1];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isInside(root: string, candidate: string): boolean {
  const normalized = root.endsWith(sep) ? root : root + sep;
  return candidate === root || candidate.startsWith(normalized);
}

async function main(): Promise<number> {
  const repoRoot = resolve(readArgument("--repo-root") ?? process.cwd());
  const outArgument = readArgument("--out");
  if (outArgument === null) {
    process.stderr.write("缺少 --out <证据目录>\n");
    return 2;
  }
  const outDir = resolve(outArgument);
  const allowedOut = resolve(repoRoot, "var", "main-transfer", "NL-020");
  if (!isInside(allowedOut, outDir)) {
    process.stderr.write("拒绝写入白名单之外的目录：" + outDir + "（只允许 " + allowedOut + " 内）\n");
    return 2;
  }

  await mkdir(outDir, { recursive: true });
  const fixtureRoot = resolve(outDir, "fixtures");
  await mkdir(fixtureRoot, { recursive: true });

  const bundle = await runEvidenceScenarios(repoRoot, fixtureRoot);

  const write = async (name: string, value: unknown): Promise<void> => {
    await writeFile(resolve(outDir, name), JSON.stringify(value, null, 2) + "\n", "utf8");
  };

  await write("capability-discovery.json", bundle.capability_report);
  await write("capability-discovery-degraded.json", bundle.degraded_report);
  await write("preflight-positive.json", bundle.results["positive_authorized"]);
  await write(
    "preflight-negative.json",
    Object.fromEntries(
      Object.entries(bundle.results).filter(([key]) => key.startsWith("negative_") || key.startsWith("degraded_")),
    ),
  );
  await write("duplicate-request.json", bundle.results["duplicate_request"]);
  await write("resume-consistency.json", bundle.resume_verdict);
  await write("input-digests.json", {
    fixture_root_digest_before: bundle.input_digests_before,
    fixture_root_digest_after: bundle.input_digests_after,
    identical: bundle.input_digests_before === bundle.input_digests_after,
  });
  await write("windows-paths.json", bundle.windows_paths);
  await write("scenarios.json", bundle.scenarios);

  const failed = bundle.scenarios.filter((item) => !item.ok);
  await write("checks.json", {
    total: bundle.scenarios.length,
    failed: failed.length,
    capability_count: bundle.capability_report.capabilities.length,
    capability_gap_count: bundle.capability_report.gaps.length,
    mcp_tool_count: bundle.capability_report.mcp.tool_count,
    unexposed_route_count: bundle.capability_report.mcp.unexposed_route_count,
    upstream_ok: bundle.capability_report.upstream.ok,
    upstream_observed_sha: bundle.capability_report.upstream.observed_sha,
    upstream_tree_dirty: bundle.capability_report.upstream.tree_dirty,
    host_reachability: bundle.capability_report.host.reachability,
  });

  for (const item of bundle.scenarios) {
    process.stdout.write((item.ok ? "PASS " : "FAIL ") + item.name + " → " + item.actual + "\n");
  }
  process.stdout.write(
    "scenarios=" + bundle.scenarios.length + " failed=" + failed.length
      + " capabilities=" + bundle.capability_report.capabilities.length + "\n",
  );
  return failed.length === 0 ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write("取证运行失败：" + (error instanceof Error ? error.stack ?? error.message : String(error)) + "\n");
    process.exitCode = 1;
  },
);
