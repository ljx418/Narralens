import { describe, expect, it } from "vitest";
import { ProductError } from "../../../src/host/creative/trusted-context.js";
import { validateWorkflowTemplateGraph } from "../../../src/host/creative/workflow-template-graph.js";

/** The host's current registration for the personal V1 chain. */
const REGISTERED = new Set(["clip.prepare", "snapshot.render", "qc.inspect", "delivery.package"]);

/** The frozen three-node graph of NL-008: definition has no media side effect, sample
 * prepares and renders, delivery inspects and packages. */
const FROZEN = [
  { id: "definition", after: [], capabilities: [] },
  { id: "sample", after: ["definition"], capabilities: ["clip.prepare", "snapshot.render"] },
  { id: "delivery", after: ["sample"], capabilities: ["qc.inspect", "delivery.package"] },
];

function refusal(nodes: unknown, registered: ReadonlySet<string> = REGISTERED): ProductError {
  try {
    validateWorkflowTemplateGraph(nodes, registered);
  } catch (error) {
    expect(error).toBeInstanceOf(ProductError);
    const failure = error as ProductError;
    expect(failure.code).toBe("INVALID_REQUEST");
    expect(failure.http_status).toBe(400);
    expect(failure.retryable).toBe(false);
    expect(typeof failure.details.reason).toBe("string");
    return failure;
  }
  throw new Error("expected the graph to be refused");
}

describe("validateWorkflowTemplateGraph — positive", () => {
  it("accepts the frozen three-node graph", () => {
    expect(validateWorkflowTemplateGraph(FROZEN, REGISTERED)).toEqual(FROZEN);
  });

  it("returns a snapshot that is independent of the input", () => {
    const input = structuredClone(FROZEN);
    const snapshot = validateWorkflowTemplateGraph(input, REGISTERED);
    input[0]!.id = "mutated";
    input[1]!.after.push("delivery");
    input[2]!.capabilities.length = 0;
    expect(snapshot).toEqual(FROZEN);
    expect(snapshot[0]).not.toBe(input[0]);
    expect(snapshot[1]!.after).not.toBe(input[1]!.after);
    expect(snapshot[2]!.capabilities).not.toBe(input[2]!.capabilities);
  });

  it("returns a frozen snapshot so a digest cannot drift after validation", () => {
    const snapshot = validateWorkflowTemplateGraph(FROZEN, REGISTERED);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot[1])).toBe(true);
    expect(Object.isFrozen(snapshot[1]!.after)).toBe(true);
    expect(Object.isFrozen(snapshot[1]!.capabilities)).toBe(true);
  });

  it("preserves node order and each array's order", () => {
    const input = [
      { id: "delivery", after: ["sample"], capabilities: ["delivery.package", "qc.inspect"] },
      { id: "sample", after: ["definition"], capabilities: ["snapshot.render", "clip.prepare"] },
      { id: "definition", after: [], capabilities: [] },
    ];
    const snapshot = validateWorkflowTemplateGraph(input, REGISTERED);
    expect(snapshot.map((node) => node.id)).toEqual(["delivery", "sample", "definition"]);
    expect(snapshot[0]!.capabilities).toEqual(["delivery.package", "qc.inspect"]);
    expect(snapshot[1]!.after).toEqual(["definition"]);
  });

  it("accepts a single node and a diamond that is not a cycle", () => {
    expect(validateWorkflowTemplateGraph([{ id: "only", after: [], capabilities: [] }], REGISTERED)).toEqual([
      { id: "only", after: [], capabilities: [] },
    ]);
    const diamond = [
      { id: "root", after: [], capabilities: [] },
      { id: "left", after: ["root"], capabilities: [] },
      { id: "right", after: ["root"], capabilities: [] },
      { id: "join", after: ["left", "right"], capabilities: ["qc.inspect"] },
    ];
    expect(validateWorkflowTemplateGraph(diamond, REGISTERED)).toEqual(diamond);
  });

  it("accepts the 16-node bound and the longest legal id", () => {
    const ids = [`a${"b".repeat(31)}`, ...Array.from({ length: 15 }, (_, index) => `n${index + 1}`)];
    const nodes = ids.map((id, index) => ({
      id,
      after: index === 0 ? [] : [ids[index - 1]!],
      capabilities: [],
    }));
    const snapshot = validateWorkflowTemplateGraph(nodes, REGISTERED);
    expect(snapshot).toHaveLength(16);
    expect(snapshot[0]!.id).toHaveLength(32);
    expect(snapshot).toEqual(nodes);
  });

  it("never mutates its input or the registered set", () => {
    const input = structuredClone(FROZEN);
    const before = JSON.stringify(input);
    const registrySize = REGISTERED.size;
    validateWorkflowTemplateGraph(input, REGISTERED);
    expect(JSON.stringify(input)).toBe(before);
    expect(REGISTERED.size).toBe(registrySize);
  });
});

describe("validateWorkflowTemplateGraph — malformed input", () => {
  it("refuses a node list that is not an array", () => {
    for (const value of [null, undefined, "nodes", 3, { id: "definition" }]) {
      expect(refusal(value).details.reason).toBe("nodes_not_array");
    }
  });

  it("refuses an empty node list and more than 16 nodes", () => {
    expect(refusal([]).details).toMatchObject({ reason: "node_count_out_of_range", node_count: 0 });
    const seventeen = Array.from({ length: 17 }, (_, index) => ({
      id: `n${index}`,
      after: index === 0 ? [] : [`n${index - 1}`],
      capabilities: [],
    }));
    expect(refusal(seventeen).details).toMatchObject({ reason: "node_count_out_of_range", node_count: 17 });
  });

  it("refuses a node that is not a record", () => {
    for (const value of [null, "definition", 7, true, []]) {
      expect(refusal([value]).details).toMatchObject({ reason: "node_not_record", node_index: 0 });
    }
  });

  it("refuses a node that is not a plain record", () => {
    class Node {
      id = "definition";
      after: string[] = [];
      capabilities: string[] = [];
    }
    expect(refusal([new Node()]).details.reason).toBe("node_not_plain_record");
    expect(refusal([new Date()]).details.reason).toBe("node_not_plain_record");
  });

  it("accepts a null-prototype record", () => {
    const node = Object.create(null, {
      id: { value: "definition", enumerable: true },
      after: { value: [], enumerable: true },
      capabilities: { value: [], enumerable: true },
    }) as { id: string; after: string[]; capabilities: string[] };
    expect(validateWorkflowTemplateGraph([node], REGISTERED)).toEqual([
      { id: "definition", after: [], capabilities: [] },
    ]);
  });

  it("refuses a missing or an extra field", () => {
    expect(refusal([{ id: "definition", after: [] }]).details).toMatchObject({
      reason: "node_field_set_invalid",
      missing: ["capabilities"],
    });
    expect(
      refusal([{ id: "definition", after: [], capabilities: [], script: "alert(1)" }]).details,
    ).toMatchObject({ reason: "node_field_set_invalid", unexpected: ["script"] });
    expect(refusal([{}]).details).toMatchObject({
      reason: "node_field_set_invalid",
      missing: ["id", "after", "capabilities"],
    });
  });

  it("refuses a field that is an accessor rather than data", () => {
    const node = { after: [] as string[], capabilities: [] as string[] };
    Object.defineProperty(node, "id", { get: () => "definition", enumerable: true });
    expect(refusal([node]).details).toMatchObject({ reason: "node_field_not_data_property", field: "id" });
  });

  it("refuses a field the object hides as non-enumerable", () => {
    const node = { id: "definition", after: [], capabilities: [] };
    Object.defineProperty(node, "command", { value: "rm -rf /", enumerable: false });
    expect(refusal([node]).details).toMatchObject({
      reason: "node_field_set_invalid",
      unexpected: ["command"],
    });
  });

  it("refuses a node id of the wrong type or shape", () => {
    expect(refusal([{ id: 1, after: [], capabilities: [] }]).details.reason).toBe("node_id_not_string");
    for (const id of ["", "-definition", "9definition", "Definition", "defini tion", "a".repeat(33), "défin", "a_b", "definition\n"]) {
      expect(refusal([{ id, after: [], capabilities: [] }]).details).toMatchObject({
        reason: "node_id_invalid",
        node_id: id,
      });
    }
  });

  it("refuses duplicate node ids", () => {
    expect(
      refusal([
        { id: "definition", after: [], capabilities: [] },
        { id: "definition", after: [], capabilities: [] },
      ]).details,
    ).toMatchObject({ reason: "node_id_duplicate", node_index: 1, node_id: "definition", first_index: 0 });
  });

  it("refuses a list field that is not an array of strings", () => {
    expect(refusal([{ id: "definition", after: "sample", capabilities: [] }]).details).toMatchObject({
      reason: "node_after_not_array",
      node_id: "definition",
      field: "after",
    });
    expect(refusal([{ id: "definition", after: [], capabilities: null }]).details.reason).toBe(
      "node_capabilities_not_array",
    );
    expect(refusal([{ id: "definition", after: [1], capabilities: [] }]).details).toMatchObject({
      reason: "node_after_entry_not_string",
      entry_index: 0,
    });
    expect(refusal([{ id: "definition", after: [], capabilities: [{}] }]).details.reason).toBe(
      "node_capabilities_entry_not_string",
    );
  });

  it("refuses a sparse list and a list carrying extra properties", () => {
    const sparse: string[] = [];
    sparse[1] = "sample";
    expect(refusal([{ id: "definition", after: sparse, capabilities: [] }]).details.reason).toBe(
      "node_after_entry_not_string",
    );
    const decorated: string[] = ["sample"];
    Object.defineProperty(decorated, "run", { value: "arbitrary", enumerable: true });
    expect(refusal([{ id: "definition", after: decorated, capabilities: [] }]).details.reason).toBe(
      "node_after_extra_property",
    );
  });

  it("refuses repeated entries inside one list", () => {
    expect(
      refusal([
        { id: "definition", after: [], capabilities: [] },
        { id: "sample", after: ["definition", "definition"], capabilities: [] },
      ]).details,
    ).toMatchObject({ reason: "node_after_duplicate_entry", node_id: "sample", entry: "definition" });
    expect(refusal([{ id: "definition", after: [], capabilities: ["qc.inspect", "qc.inspect"] }]).details).toMatchObject({
      reason: "node_capabilities_duplicate_entry",
      entry: "qc.inspect",
    });
  });

  it("refuses a registry argument that is not a set of strings", () => {
    const registries = [undefined, [], new Set([1]), new Map()] as unknown[];
    for (const registry of registries) {
      let failure: unknown;
      try {
        validateWorkflowTemplateGraph(FROZEN, registry as ReadonlySet<string>);
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(ProductError);
      expect((failure as ProductError).code).toBe("INTERNAL_ERROR");
      expect((failure as ProductError).details.reason).toBe("registered_capabilities_invalid");
    }
  });
});

describe("validateWorkflowTemplateGraph — unknown capability", () => {
  it("refuses a capability the host has not registered", () => {
    expect(
      refusal([
        { id: "definition", after: [], capabilities: [] },
        { id: "sample", after: ["definition"], capabilities: ["clip.prepare", "shell.exec"] },
      ]).details,
    ).toMatchObject({ reason: "capability_not_registered", node_id: "sample", capability: "shell.exec" });
  });

  it("accepts nothing outside the passed registry, including a different case", () => {
    expect(refusal([{ id: "definition", after: [], capabilities: ["CLIP.PREPARE"] }]).details.reason).toBe(
      "capability_not_registered",
    );
    expect(refusal([{ id: "definition", after: [], capabilities: ["clip.prepare"] }], new Set()).details.reason).toBe(
      "capability_not_registered",
    );
  });
});

describe("validateWorkflowTemplateGraph — missing dependency", () => {
  it("refuses a dependency on a node that does not exist", () => {
    expect(
      refusal([
        { id: "definition", after: [], capabilities: [] },
        { id: "sample", after: ["definition", "chapter"], capabilities: [] },
      ]).details,
    ).toMatchObject({ reason: "after_dependency_missing", node_id: "sample", dependency: "chapter" });
  });

  it("refuses a forward dependency that is never declared", () => {
    expect(refusal([{ id: "sample", after: ["definition"], capabilities: [] }]).details).toMatchObject({
      reason: "after_dependency_missing",
      node_id: "sample",
      dependency: "definition",
    });
  });

  it("refuses a self dependency before any other relation", () => {
    expect(refusal([{ id: "sample", after: ["sample"], capabilities: [] }]).details).toMatchObject({
      reason: "node_self_dependency",
      node_id: "sample",
    });
    expect(
      refusal([
        { id: "sample", after: ["sample"], capabilities: ["shell.exec"] },
        { id: "definition", after: [], capabilities: [] },
      ]).details.reason,
    ).toBe("node_self_dependency");
  });
});

describe("validateWorkflowTemplateGraph — cycles", () => {
  it("refuses a two-node cycle", () => {
    expect(
      refusal([
        { id: "definition", after: ["delivery"], capabilities: [] },
        { id: "delivery", after: ["definition"], capabilities: [] },
      ]).details,
    ).toMatchObject({ reason: "dependency_cycle", cycle: ["definition", "delivery", "definition"] });
  });

  it("refuses a longer cycle and reports its real members", () => {
    expect(
      refusal([
        { id: "a", after: [], capabilities: [] },
        { id: "b", after: ["a", "d"], capabilities: [] },
        { id: "c", after: ["b"], capabilities: [] },
        { id: "d", after: ["c"], capabilities: [] },
      ]).details,
    ).toMatchObject({ reason: "dependency_cycle", cycle: ["b", "d", "c", "b"] });
  });

  it("refuses a cycle that sits behind an acyclic prefix", () => {
    expect(
      refusal([
        { id: "root", after: [], capabilities: [] },
        { id: "x", after: ["root", "y"], capabilities: [] },
        { id: "y", after: ["x"], capabilities: [] },
      ]).details,
    ).toMatchObject({ reason: "dependency_cycle", cycle: ["x", "y", "x"] });
  });
});

describe("validateWorkflowTemplateGraph — ordering of refusals", () => {
  it("reports the structural defect before the relational one", () => {
    expect(
      refusal([
        { id: "sample", after: ["definition"], capabilities: ["shell.exec"] },
        { id: "Bad Id", after: [], capabilities: [] },
      ]).details,
    ).toMatchObject({ reason: "node_id_invalid", node_index: 1 });
  });

  it("reports a missing dependency before an unknown capability", () => {
    expect(
      refusal([{ id: "sample", after: ["definition"], capabilities: ["shell.exec"] }]).details.reason,
    ).toBe("after_dependency_missing");
  });

  it("reports a relation before a cycle", () => {
    expect(
      refusal([
        { id: "a", after: ["b"], capabilities: [] },
        { id: "b", after: ["a"], capabilities: ["shell.exec"] },
      ]).details.reason,
    ).toBe("capability_not_registered");
  });
});
