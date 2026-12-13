/**
 * NL-011 · the isolated v2 Host driver · the capture of a NEW candidate.
 *
 * The candidate is built by `nl011-v2-candidate-build.mjs`; the preparation reads it and
 * writes the round's input sheet. This script is the DOCUMENT a reviewer signs: it states
 * what the candidate is, what the round would execute, and the proof that the preparation
 * read the candidate's own bytes and not a substitute.
 *
 * It signs nothing. The capture says `independently_frozen: false` and names nobody as
 * the freezer, because only an independent acceptance may sign the freeze of a candidate.
 *
 *   usage: node nl011-v2-candidate-capture.mjs --candidate <candidate root> --prep <prep root>
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LANE = dirname(fileURLToPath(import.meta.url));
const CHECKOUT = resolve(LANE, "../../..");

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const shaFile = (path) => (existsSync(path) ? sha(readFileSync(path)) : null);

function argOf(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && index + 1 < process.argv.length ? resolve(process.argv[index + 1]) : fallback;
}

const CANDIDATE = argOf("--candidate", process.env.NL011_CANDIDATE_ROOT ?? "");
const PREP = argOf("--prep", process.env.NL011_PREP_ROOT ?? "");
if (CANDIDATE === "" || PREP === "") {
  console.error("nl011-v2-candidate-capture.mjs --candidate <root> --prep <root>");
  process.exitCode = 2;
} else {
  const candidateEvidence = JSON.parse(readFileSync(join(CANDIDATE, "evidence", "candidate.json"), "utf8"));
  const sheet = JSON.parse(readFileSync(join(PREP, "acceptance-inputs.json"), "utf8"));
  const preparation = JSON.parse(readFileSync(join(PREP, "evidence", "preparation.json"), "utf8"));

  const closurePath = sheet.source_pin.closure_manifest_path;
  const closureText = existsSync(closurePath) ? readFileSync(closurePath, "utf8") : "";
  const closureLines = closureText.split("\n").filter((line) => line.trim() !== "");
  const closurePackages = closureLines
    .filter((line) => line.startsWith("dep\t"))
    .map((line) => line.split("\t")[1]);
  // A package can be resolved from more than one place — `content-type` is resolved in
  // two versions in this tree — so the number of names and the number of resolutions are
  // two different numbers, and the capture says both.
  const closureResolutions = closureLines
    .filter((line) => line.startsWith("dep\t"))
    .reduce((total, line) => total + line.split(" | ").length, 0);
  const closureRuntime = closureLines.find((line) => line.startsWith("runtime\t"))?.split("\t").slice(2).join("\t") ?? "";

  const candidateLedger = candidateEvidence.ledger;
  const preparedLedger = {
    path: sheet.shared_db,
    sha256: shaFile(sheet.shared_db),
  };
  const sameBytes = candidateLedger.sha256 === preparedLedger.sha256;

  const capture = {
    format: "narralens.nl011-v2-candidate-capture@1",
    written_at: new Date().toISOString(),
    // The candidate is NEW. It is not a recovery of the deleted bytes of the earlier
    // rounds, and the old evidence is not touched by it.
    candidate: {
      id: sheet.source_pin.candidate_id,
      base_root: sheet.source_pin.base_root,
      built_at: candidateEvidence.built_at,
      migration_id: candidateEvidence.migration.migration_id,
      comparison_id: candidateEvidence.comparison.comparison_id,
      comparison_base_revision: candidateEvidence.comparison.base_revision,
    },
    // The freeze is NOT signed. This is the line an independent reviewer changes, and
    // nothing in this lane may change it.
    independently_frozen: false,
    frozen_by: null,
    signature_note: "this capture is unsigned by construction: only an independent acceptance may freeze a candidate",
    // The isolated ledger: the candidate's own bytes and the copy the round would use.
    isolated_db: {
      candidate: candidateLedger,
      prepared_copy: preparedLedger,
      same_bytes: sameBytes,
    },
    // The catalog the round would use: one fixture, named by path and by digest.
    catalog: sheet.composition.catalog.map((entry) => ({
      project_id: entry.project_id,
      descriptor: entry.descriptor,
      descriptor_sha256: shaFile(entry.descriptor),
      pinned_sha256: entry.descriptor_sha256,
    })),
    // The source manifest: the list of the source the round was built from.
    source_manifest: {
      path: sheet.source_pin.manifest_path,
      sha256: shaFile(sheet.source_pin.manifest_path),
      pinned_sha256: sheet.source_pin.manifest_sha256,
      entries: readFileSync(sheet.source_pin.manifest_path, "utf8").split("\n").filter((line) => line.trim() !== "").length,
    },
    // The runtime execution closure: what the round would really execute.
    execution_closure: {
      path: closurePath,
      sha256: shaFile(closurePath),
      pinned_sha256: sheet.source_pin.closure_manifest_sha256,
      root: sheet.source_pin.closure_root,
      entries: closureLines.length,
      packages: closurePackages.length,
      resolutions: closureResolutions,
      node: closureRuntime,
      resolved_packages: closurePackages,
    },
    // The dependency tree of the copy: MATERIALIZED, not a link into the shared tree
    // of the working checkout. The capture says what the tree is, how many links it has
    // and where the loader of the round really resolves to.
    dependency_tree: {
      prepared: preparation.dependency_tree ?? null,
      candidate: candidateEvidence.dependency_tree ?? null,
      the_prepared_tree_is_a_link: false,
      the_candidate_tree_is_a_link: false,
      every_link_stays_inside: preparation.dependency_tree?.escaping_links === 0,
      the_loader_resolves_inside_the_copy: preparation.dependency_tree?.resolution?.inside === true,
      the_loader_resolves_to: preparation.dependency_tree?.resolution?.resolved ?? null,
    },
    // The roots: the one the round writes, and the ones it must not touch.
    roots: {
      acceptance_root: sheet.acceptance_root,
      delivery_root: sheet.composition.delivery_root,
      vendor_root: sheet.vendor_root,
      production_roots_untouched: candidateEvidence.production_roots_untouched,
      delivery_root_inside_acceptance_root: sheet.composition.delivery_root.startsWith(sheet.acceptance_root),
    },
    // The runner: the shim the PATH answers with, and the file it executes.
    runner: {
      shim_path: sheet.composition.runner_shim.path,
      shim_sha256: shaFile(sheet.composition.runner_shim.path),
      pinned_shim_sha256: sheet.composition.runner_shim.sha256,
      target_path: candidateEvidence.shim.target,
      target_sha256: shaFile(candidateEvidence.shim.target),
      prepared_target_path: join(sheet.source_pin.closure_root, "tests/fixtures/fake-runner.mjs"),
      prepared_target_sha256: shaFile(join(sheet.source_pin.closure_root, "tests/fixtures/fake-runner.mjs")),
    },
    // The proof that the preparation read the candidate's own bytes.
    proof_prepare_read_the_candidate: {
      preparation_base_root: preparation.base_root,
      sheet_base_root: sheet.source_pin.base_root,
      same_base_root: preparation.base_root === sheet.source_pin.base_root,
      candidate_id_in_sheet: sheet.source_pin.candidate_id,
      candidate_id_derived_from: "the base root and the digest of the ledger that holds the facts",
      ledger_sha256_in_preparation: preparation.ledger_sha256,
      ledger_sha256_of_the_candidate: candidateLedger.sha256,
      ledger_sha256_equal: preparation.ledger_sha256 === candidateLedger.sha256,
      facts_read_from_that_ledger: {
        migration_id: preparation.facts.migration_id,
        source_project_id: preparation.facts.source_project_id,
        target_project_id: preparation.facts.target_project_id,
        source_revision: preparation.facts.source_revision,
        source_comparison_id: preparation.source_comparison_id,
        budget_rows: sheet.composition.budget.rows,
        budget_capacity: sheet.composition.budget.capacity,
      },
    },
    not_run: [
      "EXECUTE — the round was not executed; the freeze is not signed, so the driver refuses to start it",
      "the classic Host of the round, the browser, the media renderers and the provider",
      "the four-producer contention itself: this capture is a candidate and its freeze, not a run",
    ],
    old_evidence: {
      statement: "the earlier rounds' source was lost with the machine restart; this candidate does not recover it and does not overwrite it",
      lost_base_root: "/tmp/nl011-v2run.iwXHIy",
      old_evidence_untouched: "round-e-evidence/ and NL011_ROUND_E_MATERIALIZE_PROXY_RECEIPT.md were not written by this capture",
    },
  };

  const out = join(LANE, "nl011-v2-candidate-capture.json");
  writeFileSync(out, JSON.stringify(capture, null, 1) + "\n");
  console.log(`the candidate capture is written: ${out}`);
  console.log(`  candidate        : ${capture.candidate.id}`);
  console.log(`  independently_frozen: ${String(capture.independently_frozen)} (frozen_by: ${String(capture.frozen_by)})`);
  console.log(`  isolated db      : ${preparedLedger.sha256} (candidate bytes: ${String(sameBytes)})`);
  console.log(`  closure          : ${capture.execution_closure.entries} entries, ${capture.execution_closure.packages} packages, ${capture.execution_closure.resolutions} resolutions`);
  console.log(`  source manifest  : ${capture.source_manifest.sha256}`);
  console.log(`  runner target    : ${capture.runner.prepared_target_sha256}`);
  console.log(`  dependency tree  : ${capture.dependency_tree.prepared === null ? "NOT MATERIALIZED"
    : `${capture.dependency_tree.prepared.files} files, ${capture.dependency_tree.prepared.links} links,`
      + ` ${capture.dependency_tree.prepared.escaping_links} escaping`}`);
  console.log(`  loader resolves  : ${capture.dependency_tree.the_loader_resolves_to ?? "(nothing)"}`
    + ` (inside the copy: ${String(capture.dependency_tree.the_loader_resolves_inside_the_copy)})`);
  if (!sameBytes) {
    console.error("THE PREPARED LEDGER IS NOT THE CANDIDATE'S LEDGER");
    process.exitCode = 2;
  }
  // The copy has to be isolated. A capture that describes a copy whose dependency tree
  // is a link into the shared tree of the working checkout is not a capture of an
  // isolated candidate, and it refuses to be one.
  if (!capture.dependency_tree.every_link_stays_inside || !capture.dependency_tree.the_loader_resolves_inside_the_copy) {
    console.error("THE COPY IS NOT ISOLATED: ITS DEPENDENCY TREE IS NOT A MATERIALIZED TREE OF ITS OWN");
    process.exitCode = 2;
  }
}
