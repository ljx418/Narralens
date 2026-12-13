#!/usr/bin/env node
/**
 * The stdio MCP server executable (BRIDGE / E07).
 *
 * This is what an MCP client spawns. It speaks JSON-RPC over stdin/stdout and
 * nothing else: **stdout belongs to the protocol**. A stray `console.log` anywhere in
 * this process would corrupt the stream, so every diagnostic in this file goes to
 * stderr.
 *
 * The Host is reached over local HTTP. Its address comes from the environment:
 *
 * - `NARRALENS_HOST_URL` — the Host's base URL (default `http://127.0.0.1:4173`,
 *   the port the existing Host listens on). It must be a loopback address; the
 *   client refuses anything else before it makes a request.
 * - `NARRALENS_HOST_TOKEN` — an optional bearer token. MAIN owns authentication;
 *   the façade forwards what it is given and never invents or logs a credential.
 * - `NARRALENS_FILTER_DIGEST` — the filter digest the events-snapshot resource uses
 *   when its URI carries none. It is MAIN's policy value, so it is not defaulted
 *   here: without it the discovery and read tools work, and the events-snapshot
 *   resource answers with a configuration failure that names the missing value.
 *
 * The credentials live in the environment rather than in a file so that a client can
 * pass them per-spawn, and so that nothing has to be written to disk to run the
 * façade.
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createHostAdjunctPorts, createHostApplicationPorts } from "./host-application-ports.js";
import { createMcpServer } from "./mcp-server.js";
import { isWorkflowRouteOperation, validateWorkflowRouteInput, validateWorkflowRouteOutput, WORKFLOW_ROUTE_OPERATIONS, WORKFLOW_ROUTE_PATH } from "../contracts/workflow-route-contract.js";
import {
  LOCAL_ASSET_INVENTORY_HOST_ROUTE,
  localAssetInventoryResource,
} from "./asset-inventory-resource.js";

const baseUrl = process.env["NARRALENS_HOST_URL"] ?? "http://127.0.0.1:4173";
const token = process.env["NARRALENS_HOST_TOKEN"];
const filterDigest = process.env["NARRALENS_FILTER_DIGEST"];

const credentials = () => (token === undefined || token.length === 0 ? {} : { authorization: `Bearer ${token}` });

const ports = createHostApplicationPorts({ baseUrl, headers: credentials });
const workflowRoutePorts = createHostAdjunctPorts({ baseUrl, headers: credentials },
  Object.keys(WORKFLOW_ROUTE_OPERATIONS).filter(isWorkflowRouteOperation)
    .filter(id => WORKFLOW_ROUTE_OPERATIONS[id].tool !== null).map(id => ({
      id, method:'POST', path:WORKFLOW_ROUTE_PATH + WORKFLOW_ROUTE_OPERATIONS[id].name,
      output: id === 'workflow.route.prepare' ? 'WorkflowRun' : 'WorkflowRouteVersion',
      validateInput: (input: unknown) => validateWorkflowRouteInput(id, input),
      validateOutput: (output: unknown) => validateWorkflowRouteOutput(id, output),
    })));

// The adjunct local-material transport. It is not in the frozen registry, it uses the
// same client and the same credential, and it is counted separately from the frozen
// resources.
const adjunctPorts = createHostAdjunctPorts(
  { baseUrl, headers: credentials },
  [LOCAL_ASSET_INVENTORY_HOST_ROUTE],
);

const server = createMcpServer({
  workflowRoutePorts,
  ports,
  adjunctResources: [
    localAssetInventoryResource({
      read: (input) => adjunctPorts[LOCAL_ASSET_INVENTORY_HOST_ROUTE.id]!(input),
    }),
  ],
  ...(filterDigest === undefined || filterDigest.length === 0 ? {} : { filterDigest }),
});
const transport = new StdioServerTransport();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void server.close().finally(() => process.exit(0));
  });
}

await server.connect(transport);
