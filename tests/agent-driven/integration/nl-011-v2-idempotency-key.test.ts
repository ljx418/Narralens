/**
 * NL-011 · the isolated v2 acceptance · the idempotency key of the relayed decision.
 *
 * The frozen contract's `Meta.idempotency_key` pattern allows at most 64 characters,
 * and the validator checks it BEFORE anything else in the body. So a key that is too
 * long is not a bad request that the Host reasons about: it is a request that the
 * contract refuses with `INVALID_REQUEST` before the decision is ever looked at.
 *
 * That is exactly what the round of candidate g hit. The driver built
 * `nl011-v2-host-content-<43 character intake id>-<13 digit stamp>` — 79 characters —
 * and the Host answered `400 INVALID_REQUEST` for the content decision, so creation A
 * settled and nothing after it happened.
 *
 * These cases are the control of that seam:
 *
 * - the green case is the FROZEN validator, not a rule written here: the body the round
 *   sends now is accepted by `validateAgentRouteInput("content.relay", …)`;
 * - the red twin is the key the round really sent: the same validator refuses it, and
 *   the refusal names `/meta/idempotency_key` and nothing else;
 * - the audit says no key of this lane is ever spelled out again.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { AgentContractError, validateAgentRouteInput } from "../../../src/contracts/agent-driven-validator.js";
import {
  boundedIdempotencyKey, contentDecisionBody, IDEMPOTENCY_KEY_MAX_LENGTH, IDEMPOTENCY_KEY_PATTERN,
} from "../../../docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.js";

const LANE_DIR = "docs/execution/nl-011-queue-recovery";

/** The intake of the round that failed, and the stamp it was relayed with. */
const INTAKE = "intake-0ca757f6-daa4-4bfa-b232-74776478253e";
const STAMP = 1765344979387;
const DIGEST = "a".repeat(64);

const LANE_FILES = [
  "nl011-v2-materialize-host-driver.ts",
  "nl011-v2-isolated-host.ts",
  "nl011-v2-materialize-host-prepare.ts",
] as const;

function violationsOf(body: unknown):
{ instancePath?: string | undefined; keyword?: string | undefined; message?: string | undefined }[] {
  try {
    validateAgentRouteInput("content.relay", body);
  } catch (error) {
    expect(error).toBeInstanceOf(AgentContractError);
    const contract = error as AgentContractError;
    expect(contract.code).toBe("INVALID_REQUEST");
    return contract.violations.map((violation) => ({
      instancePath: violation.instancePath,
      keyword: violation.keyword,
      message: violation.message,
    }));
  }
  throw new Error("The frozen validator accepted a body it must refuse");
}

it("the content decision the round sends is accepted by the frozen contract", () => {
  // The body is built by the SAME helper the driver builds it with.
  const built = captureRefusal(() => contentDecisionBody({ intakeId: INTAKE, intakeVersion: 1, inputDigest: DIGEST }));
  expect(built.refusal?.message ?? "", "the key the round sends must be built inside the frozen limit").toBe("");
  const body = built.value!;
  expect(() => validateAgentRouteInput("content.relay", body)).not.toThrow();
  expect(body.meta.idempotency_key.length).toBeLessThanOrEqual(IDEMPOTENCY_KEY_MAX_LENGTH);
  expect(IDEMPOTENCY_KEY_PATTERN.test(body.meta.idempotency_key)).toBe(true);
  // Every other string of the body is inside the contract's own limits too.
  for (const value of [body.request_id, body.source_message_ref, body.meta.correlation_id, body.intake_id]) {
    expect(value.length, value).toBeLessThanOrEqual(64);
    expect(value, value).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
  }
});

it("the key the round really sent is refused by the frozen contract, and only for that", () => {
  // The exact key of candidate g: the prefix, the intake id, the stamp.
  const oldKey = `nl011-v2-host-content-${INTAKE}-${STAMP}`;
  expect(oldKey.length).toBeGreaterThan(IDEMPOTENCY_KEY_MAX_LENGTH);
  const built = captureRefusal(() => contentDecisionBody({ intakeId: INTAKE, intakeVersion: 1, inputDigest: DIGEST }));
  expect(built.refusal?.message ?? "", "the key the round sends must be built inside the frozen limit").toBe("");
  const body = built.value!;
  const refused = { ...body, meta: { ...body.meta, idempotency_key: oldKey } };
  const violations = violationsOf(refused);
  // ONE violation, and it is the key: the refusal is not about anything else in the body.
  expect(violations).toHaveLength(1);
  expect(violations[0]!.instancePath).toBe("/meta/idempotency_key");
  expect(violations[0]!.keyword).toBe("pattern");
});

it("a key for an intake whose id fills the contract still fits", () => {
  const longIntake = `intake-${"a".repeat(57)}`;
  expect(longIntake.length).toBe(64);
  const built = captureRefusal(() => contentDecisionBody({ intakeId: longIntake, intakeVersion: 1, inputDigest: DIGEST }));
  expect(built.refusal?.message ?? "", "the key of an intake that fills the contract must still be built").toBe("");
  const body = built.value!;
  expect(body.meta.idempotency_key.length).toBeLessThanOrEqual(IDEMPOTENCY_KEY_MAX_LENGTH);
  expect(() => validateAgentRouteInput("content.relay", body)).not.toThrow();
});

it("the same closure asks twice with the same key, and a different closure with a different one", () => {
  const built = captureRefusal(() => contentDecisionBody({ intakeId: INTAKE, intakeVersion: 1, inputDigest: DIGEST }));
  expect(built.refusal?.message ?? "", "the key of a closure must be built inside the frozen limit").toBe("");
  const first = built.value!;
  const again = contentDecisionBody({ intakeId: INTAKE, intakeVersion: 1, inputDigest: DIGEST });
  const other = contentDecisionBody({ intakeId: INTAKE, intakeVersion: 2, inputDigest: DIGEST });
  // A retry is a recall of the first decision, not a second one: the key AND the
  // request id are the same, so the Host compares equal digests when it recalls.
  expect(again.meta.idempotency_key).toBe(first.meta.idempotency_key);
  expect(again.request_id).toBe(first.request_id);
  // A different closure can never collide with it.
  expect(other.meta.idempotency_key).not.toBe(first.meta.idempotency_key);
  expect(other.request_id).not.toBe(first.request_id);
});

it("every key this lane builds is inside the frozen limit", () => {
  const scopes = ["intake", "confirm", "create", "task", "content", "content-req", "run", "auth",
    "control-replay", "control-materialize", "replay", "materialize"];
  const built = captureRefusal(() => scopes.map((scope) => boundedIdempotencyKey(scope, `identity|${scope}`)));
  expect(built.refusal?.message ?? "", "every key of this lane must be built inside the frozen limit").toBe("");
  const keys = built.value!;
  for (const key of keys) {
    expect(key.length, key).toBeLessThanOrEqual(IDEMPOTENCY_KEY_MAX_LENGTH);
    expect(IDEMPOTENCY_KEY_PATTERN.test(key), key).toBe(true);
  }
  // Distinct scopes are distinct keys: the scope is part of the key, not only hashed.
  expect(new Set(keys).size).toBe(keys.length);
});

it("no idempotency key of this lane is spelled out as a template", () => {
  for (const file of LANE_FILES) {
    const lines = readFileSync(join(LANE_DIR, file), "utf8").split("\n");
    lines.forEach((line, index) => {
      const assigns = /idempotency_?[Kk]ey\s*[:=]/.test(line);
      if (!assigns) return;
      // A key may be NAMED here — never spelled. The one shape of a key is the
      // helper's, and the helper bounds it by construction.
      const spelled = (line.match(/`[^`]*`/g) ?? []).filter((text) => text.includes("nl011-v2-"));
      expect(spelled, `${file}:${index + 1}`).toEqual([]);
    });
  }
});

it("every key of this lane comes from the one bounded helper", () => {
  const helper = readFileSync(join(LANE_DIR, "nl011-v2-isolated-host.ts"), "utf8");
  expect(helper).toContain("export function boundedIdempotencyKey(");
  // The shape of a KEY is spelled exactly once: in the helper. Every other template of
  // this lane names a correlation id, which the contract bounds in the same way but
  // which is not an idempotency key.
  const templates = LANE_FILES.flatMap((file) => readFileSync(join(LANE_DIR, file), "utf8")
    .split("\n").flatMap((line, index) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return [];
      return [...line.matchAll(/`nl011-v2-[^`]*`/g)]
        .map((match) => ({ file, line: index + 1, text: match[0], correlation: /correlation_?[Ii]d\s*[:=]/.test(line) }));
    }));
  expect(templates.filter((template) => !template.correlation).map((template) => ({ file: template.file, text: template.text })))
    .toEqual([{ file: "nl011-v2-isolated-host.ts", text: "`nl011-v2-${scope}-${digest}`" }]);
  // And every file that builds a body uses the helper.
  for (const file of LANE_FILES) {
    expect(readFileSync(join(LANE_DIR, file), "utf8"), file).toContain("boundedIdempotencyKey(");
  }
});

/**
 * A call that must NOT refuse, and the refusal it made when it did.
 *
 * The helper of the key refuses on purpose when the key would not fit the contract, and
 * that refusal is a failure of the RULE, not of the case. So the refusal is caught here
 * and the case asserts on it BY NAME: what the reporter shows is the expectation that
 * did not hold — with the refusal's own message in it — and not a case that threw.
 */
function captureRefusal<T>(run: () => T): { value?: T; refusal?: Error } {
  try {
    return { value: run() };
  } catch (error) {
    return { refusal: error instanceof Error ? error : new Error(String(error)) };
  }
}
