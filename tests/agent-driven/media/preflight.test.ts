import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runPreflight } from "../../../src/host/preflight/preflight.js";
import { computeRenderConfigDigest } from "../../../src/host/render/render-profile.js";
import { RENDER_PIN } from "../../../src/host/render/upstream-pin.js";
import { makeClosure, removeDirectory, renderSpec, temporaryDirectory } from "./support.js";

/**
 * The preflight.
 *
 * Module checks: each blocking fact is checked in isolation, so a test says which fact
 * stopped the render rather than only that something did. The real T20 acceptance
 * (a real render, a real disk, a real process) is `NOT_RUN`.
 */

const dirs: string[] = [];

afterEach(async () => {
  while (dirs.length > 0) await removeDirectory(dirs.pop()!);
});

async function directory(label: string): Promise<string> {
  const path = await temporaryDirectory(label);
  dirs.push(path);
  return path;
}

function findingStatus(report: { findings: readonly { id: string; status: string }[] }, id: string): string | undefined {
  return report.findings.find((finding) => finding.id === id)?.status;
}

describe("the preflight", () => {
  it("clears a closure whose rights, digest and configuration all hold", async () => {
    const source = await directory("preflight-ok-source");
    const staging = await directory("preflight-ok-staging");
    const closure = await makeClosure({ directory: source, with_asset: true, with_supplement: true });
    const spec = renderSpec({
      config_digest: computeRenderConfigDigest({
        render_spec: renderSpec(),
        upstream_sha: RENDER_PIN.upstream_sha,
        worker_sha256: RENDER_PIN.worker_sha256,
      }),
    });

    const report = await runPreflight({
      closure,
      render_spec: spec,
      project_id: closure.project_id,
      snapshot_id: closure.snapshot_id,
      expected_source_digest: closure.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: staging,
      required_supplements: [],
    });

    expect(findingStatus(report, "snapshot_identity")).toBe("pass");
    expect(findingStatus(report, "inputs_local")).toBe("pass");
    expect(findingStatus(report, "inputs_rights")).toBe("pass");
    expect(findingStatus(report, "render_spec")).toBe("pass");
    expect(findingStatus(report, "render_config")).toBe("pass");
    expect(findingStatus(report, "output_space")).toBe("pass");
  });

  it("blocks a snapshot whose rights were never cleared", async () => {
    const source = await directory("preflight-rights-source");
    const staging = await directory("preflight-rights-staging");
    const closure = await makeClosure({
      directory: source,
      with_asset: true,
      rights: [{ asset_id: "clip.mp4", status: "restricted", commercial_use: false, ref: "rights_01" }],
    });

    const report = await runPreflight({
      closure,
      render_spec: renderSpec(),
      project_id: closure.project_id,
      snapshot_id: closure.snapshot_id,
      expected_source_digest: closure.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: staging,
      required_supplements: [],
    });

    expect(findingStatus(report, "inputs_rights")).toBe("block");
    expect(report.ok).toBe(false);
  });

  it("blocks an asset that has no rights fact at all", async () => {
    const source = await directory("preflight-norights-source");
    const staging = await directory("preflight-norights-staging");
    const closure = await makeClosure({ directory: source, with_asset: true, rights: [] });

    const report = await runPreflight({
      closure,
      render_spec: renderSpec(),
      project_id: closure.project_id,
      snapshot_id: closure.snapshot_id,
      expected_source_digest: closure.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: staging,
      required_supplements: [],
    });

    expect(findingStatus(report, "inputs_rights")).toBe("block");
  });

  it("blocks a configuration digest that does not name this renderer", async () => {
    const source = await directory("preflight-config-source");
    const staging = await directory("preflight-config-staging");
    const closure = await makeClosure({ directory: source });

    const report = await runPreflight({
      closure,
      render_spec: renderSpec({ config_digest: "b".repeat(64) }),
      project_id: closure.project_id,
      snapshot_id: closure.snapshot_id,
      expected_source_digest: closure.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: staging,
      required_supplements: [],
    });

    expect(findingStatus(report, "render_config")).toBe("block");
  });

  it("blocks an engine version that names nothing this Host can pin", async () => {
    const source = await directory("preflight-engine-source");
    const staging = await directory("preflight-engine-staging");
    const closure = await makeClosure({ directory: source });

    const report = await runPreflight({
      closure,
      render_spec: renderSpec({ engine_version: "openfilm@0.0.1" }),
      project_id: closure.project_id,
      snapshot_id: closure.snapshot_id,
      expected_source_digest: closure.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: staging,
      required_supplements: [],
    });

    expect(findingStatus(report, "render_spec")).toBe("block");
  });

  it("blocks a snapshot that is not the one that was asked for", async () => {
    const source = await directory("preflight-identity-source");
    const staging = await directory("preflight-identity-staging");
    const closure = await makeClosure({ directory: source });

    const report = await runPreflight({
      closure,
      render_spec: renderSpec(),
      project_id: closure.project_id,
      snapshot_id: "another_snapshot",
      expected_source_digest: closure.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: staging,
      required_supplements: [],
    });

    expect(findingStatus(report, "snapshot_identity")).toBe("block");
  });

  it("blocks a snapshot that does not carry what was promised", async () => {
    const source = await directory("preflight-supplement-source");
    const staging = await directory("preflight-supplement-staging");
    const complete = await makeClosure({ directory: source, with_supplement: true });
    const closure = { ...complete, entries: complete.entries.filter((entry) => entry.role !== "subtitles") };

    const report = await runPreflight({
      closure,
      render_spec: renderSpec(),
      project_id: closure.project_id,
      snapshot_id: closure.snapshot_id,
      expected_source_digest: closure.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: staging,
      required_supplements: ["rights", "subtitles"],
    });

    expect(findingStatus(report, "inputs_complete")).toBe("block");
    expect(report.ok).toBe(false);
  });

  it("blocks a snapshot that does not carry the roles A always requires", async () => {
    const source = await directory("preflight-mandatory-source");
    const staging = await directory("preflight-mandatory-staging");
    const closure = await makeClosure({ directory: source, with_supplement: true });
    // The subtitles are taken out of the closure. The request asks for nothing, and it
    // may not ask for less: A's promised roles are not the caller's to drop.
    const withoutSubtitles = {
      ...closure,
      entries: closure.entries.filter((entry) => entry.role !== "subtitles"),
    };

    const report = await runPreflight({
      closure: withoutSubtitles,
      render_spec: renderSpec(),
      project_id: withoutSubtitles.project_id,
      snapshot_id: withoutSubtitles.snapshot_id,
      expected_source_digest: withoutSubtitles.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: staging,
      required_supplements: [],
    });

    expect(findingStatus(report, "inputs_complete")).toBe("block");
    expect(report.ok).toBe(false);
  });

  it("blocks when the pinned upstream is not there", async () => {
    const source = await directory("preflight-upstream-source");
    const staging = await directory("preflight-upstream-staging");
    const closure = await makeClosure({ directory: source });

    const report = await runPreflight({
      closure,
      render_spec: renderSpec(),
      project_id: closure.project_id,
      snapshot_id: closure.snapshot_id,
      expected_source_digest: closure.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: staging,
      required_supplements: [],
    });

    expect(findingStatus(report, "upstream_pin")).toBe("block");
    expect(report.ok).toBe(false);
  });

  it("blocks when the staging area cannot be measured", async () => {
    const source = await directory("preflight-space-source");
    const closure = await makeClosure({ directory: source });

    const report = await runPreflight({
      closure,
      render_spec: renderSpec(),
      project_id: closure.project_id,
      snapshot_id: closure.snapshot_id,
      expected_source_digest: closure.source_digest,
      upstream_root: join(source, "no-checkout-here"),
      staging_parent: join(source, "no-staging-here"),
      required_supplements: [],
    });

    expect(findingStatus(report, "output_space")).toBe("block");
  });
});

it('accepts explicitly cleared local noncommercial use without upgrading rights or sharing commercial package identity',async()=>{
 const source=await directory('personal-preflight'),staging=await directory('personal-preflight-stage');
 const closure=await makeClosure({directory:source,with_asset:true,rights:[{asset_id:'clip.mp4',status:'cleared',commercial_use:false,ref:'rights_01'}]});
 const args={closure,render_spec:renderSpec(),project_id:closure.project_id,snapshot_id:closure.snapshot_id,expected_source_digest:closure.source_digest,upstream_root:source,staging_parent:staging,required_supplements:[]};
 expect(findingStatus(await runPreflight(args),'inputs_rights')).toBe('block');
 const local=await runPreflight({...args,intended_use:'personal_noncommercial'});
 expect(findingStatus(local,'inputs_rights')).toBe('pass');expect(local.findings.find(f=>f.id==='inputs_rights')?.reason).toContain('commercial permission is NOT certified');
 expect(closure.rights[0]!.commercial_use).toBe(false);
 const {renderStageKeys}=await import('../../../src/host/render/render-snapshot.js');
 expect(renderStageKeys(closure.project_id,closure.snapshot_id,args.render_spec,'personal_noncommercial').package_id).not.toBe(renderStageKeys(closure.project_id,closure.snapshot_id,args.render_spec).package_id);
 const restricted={...closure,rights:closure.rights.map(r=>({...r,status:'restricted' as const}))};
 expect(findingStatus(await runPreflight({...args,closure:restricted,intended_use:'personal_noncommercial'}),'inputs_rights')).toBe('block');
});
