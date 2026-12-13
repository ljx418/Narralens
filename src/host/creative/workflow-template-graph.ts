/**
 * NL-008 workflow template graph validator.
 *
 * A template graph is user-defined data, so it is validated as data and nothing else: this
 * module registers nothing, schedules nothing, reads no path, touches no network and keeps
 * no state. Its only output is either a ProductError or an independent snapshot of the input
 * that MAIN can digest and bind to an execution path. Which node actually runs, and which
 * review gate is bound to it, stays MAIN's decision.
 *
 * The rules here are compatible with the fixed `personal-short-film` profile: that profile's
 * three stages (definition -> sample -> delivery) validate unchanged, and nothing below
 * reinterprets its stage ids, its capability list or its gates.
 *
 * Checks run in a fixed order so that one input always produces one stable reason:
 *   1. the registry argument itself (a host mistake, not a request mistake),
 *   2. the node list shape and size,
 *   3. each node's shape, field types and field set, in input order,
 *   4. each node's dependencies and capabilities, in input order,
 *   5. dependency cycles.
 */

import { ProductError } from "./trusted-context.js";
import type { WorkflowTemplateGraph, WorkflowTemplateNode } from "../../contracts/workflow-route-contract.js";

/** One validated node. Nothing but these three fields survives validation.
 *
 * The node shape itself is a contract DTO: the App names it and the Host validates it, so
 * it is owned by the contract layer and only re-exported here. */
export type { WorkflowTemplateNode, WorkflowTemplateGraph };

/** The only fields a node record may carry. */
export const WORKFLOW_TEMPLATE_NODE_FIELDS = ["id", "after", "capabilities"] as const;

/** Inclusive bounds on the node count. */
export const WORKFLOW_TEMPLATE_GRAPH_MIN_NODES = 1;
export const WORKFLOW_TEMPLATE_GRAPH_MAX_NODES = 16;

/** 1-32 characters of lowercase ASCII letters, digits and hyphens, starting with a letter. */
const NODE_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

const ABSENT = Symbol("absent");

/** Every refusal is an INVALID_REQUEST: a template graph is authored data, and re-sending the
 * same bytes must never succeed. The reason lives in `details.reason` and in the message. */
function refuse(reason: string, message: string, details: Record<string, unknown> = {}): never {
  throw new ProductError("INVALID_REQUEST", message, {
    details: { reason, ...details },
  });
}

/** The registry is server-passed, so a wrong argument is a host fault rather than a bad
 * request. It is checked before any untrusted value is read. */
function readCapabilityRegistry(registeredCapabilities: unknown): ReadonlySet<string> {
  if (!(registeredCapabilities instanceof Set)) {
    throw new ProductError("INTERNAL_ERROR", "The registered capability set must be a Set", {
      details: { reason: "registered_capabilities_invalid" },
    });
  }
  for (const entry of registeredCapabilities) {
    if (typeof entry !== "string") {
      throw new ProductError("INTERNAL_ERROR", "The registered capability set must hold only strings", {
        details: { reason: "registered_capabilities_invalid" },
      });
    }
  }
  return registeredCapabilities;
}

/** Reads an own property without ever invoking an accessor: a getter on untrusted data would
 * be an arbitrary script the validator must not run. */
function dataValue(holder: object, key: string, nodeIndex: number): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(holder, key);
  if (descriptor === undefined) return ABSENT;
  if (!("value" in descriptor)) {
    refuse("node_field_not_data_property", "Workflow template graph node fields must be plain data properties", {
      node_index: nodeIndex,
      field: key,
    });
  }
  return descriptor.value;
}

function readStringList(
  value: unknown,
  field: "after" | "capabilities",
  nodeIndex: number,
  nodeId: string,
): readonly string[] {
  if (!Array.isArray(value)) {
    refuse(`node_${field}_not_array`, `Workflow template graph node ${field} must be an array`, {
      node_index: nodeIndex,
      node_id: nodeId,
      field,
    });
  }
  // An array carrying anything beyond its own entries would lose that data silently in the
  // snapshot, so it is refused rather than quietly dropped.
  if (Object.getOwnPropertySymbols(value).length > 0 || Object.keys(value).length > value.length) {
    refuse(`node_${field}_extra_property`, `Workflow template graph node ${field} must carry no property beyond its entries`, {
      node_index: nodeIndex,
      node_id: nodeId,
      field,
    });
  }
  const entries: string[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    const entry: unknown = descriptor && "value" in descriptor ? descriptor.value : undefined;
    if (typeof entry !== "string") {
      refuse(`node_${field}_entry_not_string`, `Workflow template graph node ${field} entries must be strings`, {
        node_index: nodeIndex,
        node_id: nodeId,
        field,
        entry_index: index,
      });
    }
    if (seen.has(entry)) {
      refuse(`node_${field}_duplicate_entry`, `Workflow template graph node ${field} entries must be unique`, {
        node_index: nodeIndex,
        node_id: nodeId,
        field,
        entry,
      });
    }
    seen.add(entry);
    entries.push(entry);
  }
  return entries;
}

interface ReadNode {
  readonly id: string;
  readonly after: readonly string[];
  readonly capabilities: readonly string[];
}

function readNode(value: unknown, nodeIndex: number): ReadNode {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    refuse("node_not_record", "Workflow template graph node must be a record", { node_index: nodeIndex });
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    refuse("node_not_plain_record", "Workflow template graph node must be a plain record", { node_index: nodeIndex });
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    refuse("node_field_set_invalid", "Workflow template graph node must hold exactly id, after and capabilities", {
      node_index: nodeIndex,
      unexpected: ["<symbol>"],
    });
  }
  const names = Object.getOwnPropertyNames(value);
  const unexpected = names.filter((name) => !WORKFLOW_TEMPLATE_NODE_FIELDS.includes(name as (typeof WORKFLOW_TEMPLATE_NODE_FIELDS)[number]));
  const missing = WORKFLOW_TEMPLATE_NODE_FIELDS.filter((field) => !names.includes(field));
  if (unexpected.length > 0 || missing.length > 0) {
    refuse("node_field_set_invalid", "Workflow template graph node must hold exactly id, after and capabilities", {
      node_index: nodeIndex,
      missing,
      unexpected,
    });
  }

  const rawId = dataValue(value, "id", nodeIndex);
  if (typeof rawId !== "string") {
    refuse("node_id_not_string", "Workflow template graph node id must be a string", { node_index: nodeIndex });
  }
  if (!NODE_ID_PATTERN.test(rawId)) {
    refuse(
      "node_id_invalid",
      "Workflow template graph node id must be 1 to 32 lowercase ASCII letters, digits or hyphens and start with a letter",
      { node_index: nodeIndex, node_id: rawId },
    );
  }

  return {
    id: rawId,
    after: readStringList(dataValue(value, "after", nodeIndex), "after", nodeIndex, rawId),
    capabilities: readStringList(dataValue(value, "capabilities", nodeIndex), "capabilities", nodeIndex, rawId),
  };
}

function assertRelations(nodes: readonly ReadNode[], registered: ReadonlySet<string>): void {
  const ids = new Set(nodes.map((node) => node.id));
  for (const node of nodes) {
    for (const dependency of node.after) {
      if (dependency === node.id) {
        refuse("node_self_dependency", "Workflow template graph node must not depend on itself", { node_id: node.id });
      }
      if (!ids.has(dependency)) {
        refuse("after_dependency_missing", "Workflow template graph node depends on a node that does not exist", {
          node_id: node.id,
          dependency,
        });
      }
    }
    for (const capability of node.capabilities) {
      if (!registered.has(capability)) {
        refuse("capability_not_registered", "Workflow template graph node requires a capability that is not registered", {
          node_id: node.id,
          capability,
        });
      }
    }
  }
}

function assertAcyclic(nodes: readonly ReadNode[]): void {
  const byId = new Map(nodes.map((node) => [node.id, node] as const));
  const settled = new Set<string>();
  const stack: string[] = [];
  const visit = (id: string): void => {
    if (stack.includes(id)) {
      refuse("dependency_cycle", "Workflow template graph dependencies must not form a cycle", {
        node_id: id,
        cycle: [...stack.slice(stack.indexOf(id)), id],
      });
    }
    if (settled.has(id)) return;
    stack.push(id);
    for (const dependency of byId.get(id)!.after) visit(dependency);
    stack.pop();
    settled.add(id);
  };
  for (const node of nodes) visit(node.id);
}

/**
 * Validates an authored workflow template graph against the host's registered capabilities.
 *
 * @param nodes untrusted value; 1-16 records holding exactly `id`, `after` and `capabilities`
 * @param registeredCapabilities the host's current read-only capability set
 * @returns an independent, frozen snapshot preserving node order and each array's order
 * @throws ProductError INVALID_REQUEST for any authored-data defect, INTERNAL_ERROR when the
 * registry argument is not a set of strings
 */
export function validateWorkflowTemplateGraph(
  nodes: unknown,
  registeredCapabilities: ReadonlySet<string>,
): WorkflowTemplateGraph {
  const registered = readCapabilityRegistry(registeredCapabilities);

  if (!Array.isArray(nodes)) {
    refuse("nodes_not_array", "Workflow template graph nodes must be an array");
  }
  if (nodes.length < WORKFLOW_TEMPLATE_GRAPH_MIN_NODES || nodes.length > WORKFLOW_TEMPLATE_GRAPH_MAX_NODES) {
    refuse(
      "node_count_out_of_range",
      `Workflow template graph must hold ${WORKFLOW_TEMPLATE_GRAPH_MIN_NODES} to ${WORKFLOW_TEMPLATE_GRAPH_MAX_NODES} nodes`,
      { node_count: nodes.length },
    );
  }

  const read: ReadNode[] = [];
  const seenIds = new Map<string, number>();
  for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
    const node = readNode(nodes[nodeIndex], nodeIndex);
    const firstIndex = seenIds.get(node.id);
    if (firstIndex !== undefined) {
      refuse("node_id_duplicate", "Workflow template graph node ids must be unique", {
        node_index: nodeIndex,
        node_id: node.id,
        first_index: firstIndex,
      });
    }
    seenIds.set(node.id, nodeIndex);
    read.push(node);
  }

  assertRelations(read, registered);
  assertAcyclic(read);

  return Object.freeze(
    read.map((node) =>
      Object.freeze({
        id: node.id,
        after: Object.freeze([...node.after]),
        capabilities: Object.freeze([...node.capabilities]),
      }),
    ),
  );
}
