// Compile the approved 30 fps folder selection against an existing source index.
// Reject incompatible grids instead of rounding away a protected boundary.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import {
  parseSegmentIndex,
  proposeEditCandidates,
} from "../../../src/host/creative/edit-proposal.js";
const [workspace, indexFile, editFile, destination] = process.argv.slice(2);
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const hash = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const path = resolve(workspace, "grant.json"),
  grant = read(path),
  edit = read(editFile);
const discovery = resolve(workspace, "discovery.json"),
  rows = read(discovery).items;
if (
  edit.grant !== hash(path) ||
  edit.discovery !== hash(discovery) ||
  grant.account !== edit.account ||
  grant.scope !== "local-preview"
)
  throw Error("stale grant");
if (
  edit.reaction_session &&
  (!/^[a-f0-9]{64}$/.test(edit.reaction_session) ||
    read(resolve(workspace, "current-" + edit.reaction_session + ".json"))
      .digest !== edit.reaction_digest)
)
  throw Error("superseded selection");
const raw = read(indexFile);
if (grant.fixture === true)
  for (const s of raw.sources) s.origin.label = "TEST_FIXTURE";
const r = parseSegmentIndex(raw);
if (!r.ok) throw Error(r.errors.join(","));
const authorizations = new Map();
const must_keep = [],
  audio_overrides = [];
for (const [i, shot] of edit.shots.entries()) {
  if (!Object.hasOwn(rows, shot.ref) || !/^[a-f0-9]{20}$/.test(shot.ref))
    throw Error("unknown id");
  const proxy = resolve(dirname(indexFile), "../picture", shot.ref + ".mp4");
  const source = r.index.sources.find(
    (s) => resolve(s.root, s.relative_path) === proxy,
  );
  if (!source?.probe?.time_base || source.sha256 !== hash(proxy))
    throw Error("source mismatch");
  const [num, den] = source.probe.time_base.split("/").map(Number);
  const pts = (frame: number) => {
    const ticks = (frame * den) / (30 * num);
    if (!Number.isSafeInteger(ticks)) throw Error("incompatible time base");
    return ticks;
  };
  const source_id = source.source_id;
  authorizations.set(source_id, {
    source_id,
    sha256: source.sha256,
    scope: "edit-selection",
    granted_by: grant.account,
    evidence_path: path,
    evidence_sha256: edit.grant,
    note: "verified picture proxy only; source audio handled in folder selection",
    allows_non_real_material: grant.fixture === true,
  });
  must_keep.push({
    kind: "source_range" as const,
    condition_id: "choice-" + i,
    source_id,
    time_base: source.probe.time_base,
    start_pts: 0,
    end_pts: pts(shot.frames),
    reason: shot.reason,
  });
  audio_overrides.push({
    shot_id: "album-shot-" + (i + 1),
    source_audio: "mute" as const,
    reason: "selection",
  });
}
const result = proposeEditCandidates({
  index: r.index,
  goal: edit.intent,
  budget_us: Math.ceil(
    (edit.shots.reduce((n: number, s: { frames: number }) => n + s.frames, 0) *
      1e6) /
      30,
  ),
  authorizations: [...authorizations.values()],
  must_keep,
  beats: [],
  transcripts: [],
  forbidden: [],
  audio_references: [],
  plans: [
    {
      candidate_id: "album",
      variant: "full",
      title: "本机选段",
      strategy_kind: "chronology",
      strategy_rationale: "按已选叙事顺序",
      summary: edit.intent,
      shot_count: must_keep.length,
      narration: false,
      audio_overrides,
    },
  ],
});
if (!result.ok)
  throw Error(JSON.stringify(result.rejections.map((x) => x.code)));
writeFileSync(destination, JSON.stringify(result, null, 2), { flag: "wx" });
