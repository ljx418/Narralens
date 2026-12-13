/**
 * The MCP façade (BRIDGE / E07, case A-MCP).
 *
 * A stdio MCP server that exposes the frozen CP-A0 registry and nothing else. It is
 * a *protocol* surface over the Host's application ports: it does not implement a
 * single business rule, it validates, routes and reports.
 *
 * What the façade guarantees:
 *
 * - **An exact tool allowlist.** The tool list is derived from the registry: a route
 *   with a `tool` name becomes a tool, a route without one does not. The trusted-UI
 *   and native-bridge routes have no tool, so no MCP client can call
 *   `review.decide` or `editor.native.ack` and pretend to be the human or the
 *   editor.
 * - **A contract handshake before every dispatch.** Before the façade asks the
 *   Host for anything except the instance itself, it verifies the Host's
 *   `api_version` and `contract_version` against the frozen contract. The check is
 *   repeated for every dispatch and its result is never remembered: a Host can be
 *   replaced under a façade that is still connected, and a remembered "the contract
 *   was fine earlier" would keep dispatching to a Host the façade has never
 *   spoken to. A Host that speaks a different contract is refused *before* a write
 *   is sent, not after. The handshake is a real read of the Host's own instance;
 *   the façade does not invent capabilities or a registration.
 * - **Strict inputs and outputs, on both surfaces.** Every tool call and every
 *   resource read validates its input against the route's contract definition
 *   before the port is called, and validates the port's output against the route's
 *   output definition before the client sees it. Unknown fields are rejected, not
 *   stripped. An off-contract value becomes an internal error rather than a fact the
 *   client acts on.
 * - **Contract errors.** A failure is reported with the contract's `Error`
 *   envelope — the same code, status, retryability and next actions the Host would
 *   have used — so a client can tell "resynchronise" from "retry" from "this will
 *   never work".
 *
 * `tools/list` is protocol-only: it is answered by the façade alone and never
 * touches the Host. Everything that dispatches to the Host performs the handshake
 * first.
 */

import { randomUUID } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import type {
  CallToolResult,
  ListResourceTemplatesResult,
  ListResourcesResult,
  ListToolsResult,
  ReadResourceResult,
  Tool,
} from "@modelcontextprotocol/sdk/types.js";
import type { ApplicationPorts, Context, Error as AgentError, Instance } from "../contracts/agent-driven-types.js";
import {
  AgentContractError,
  validateAgentDefinition,
  validateAgentRouteInput,
  validateAgentRouteOutput,
} from "../contracts/agent-driven-validator.js";
import { HostCallError, RAW_INSTANCE_ACCESSOR } from "./host-application-ports.js";
import {
  buildAgentError,
  errorFromConfiguration,
  errorFromInvalidRequest,
} from "./host-error-mapping.js";
import {
  AGENT_RESOURCES,
  exposedToolRoutes,
  isResourceTemplate,
  matchResourceUri,
  routeById,
  routeByToolName,
  type AgentRouteView,
} from "./registry-view.js";
import { inlineAgentSchema, toolDescription, toolInputSchema } from "./tool-schemas.js";
import { isWorkflowRouteOperation, validateWorkflowRouteInput, validateWorkflowRouteOutput, WORKFLOW_ROUTE_OPERATIONS } from "../contracts/workflow-route-contract.js";
import { matchAdjunctResourceUri, type AdjunctResourceView } from "./asset-inventory-resource.js";

/** The name the façade reports to a client. */
export const MCP_SERVER_NAME = "narralens";
/** The façade's own version. It is not the contract version; see `instance`. */
export const MCP_SERVER_VERSION = "1.0.0";

/** The contract version this façade speaks. */
export const FACADE_CONTRACT_VERSION = "cp-a0-r4";
/**
 * Every contract version this façade can talk to, spelled out in full.
 *
 * The list is EXACT. A Host is accepted only when its `contract_version` is one of
 * these strings, character for character: there is no prefix match and no range
 * match, so `cp-a0-r4+chapter-feedback`, `cp-a0-r4+chapter-feedback-v2`,
 * `cp-a0-r4+chapter-feedback-v10` and `cp-a0-r5` are refused exactly like any
 * other unknown version.
 *
 * The entries after the base are the reviewed additive profiles of the frozen
 * CP-A0 base: the personal profile, the research intake profile, the research
 * execution profile and the NL-013 chapter-feedback profile. The base `cp-a0-r4`
 * is still the first of them and a Host that speaks it is still accepted, so the
 * prior behaviour of every earlier version is unchanged.
 */
export const FACADE_SUPPORTED_CONTRACTS:readonly string[]=[FACADE_CONTRACT_VERSION,"cp-a0-r4+personal-v1","cp-a0-r4+research-intake-v1","cp-a0-r4+research-v1","cp-a0-r4+chapter-feedback-v1"];
/**
 * True when the Host's exact `contract_version` is one this façade speaks.
 *
 * The comparison is equality against the frozen list. It is never a prefix test,
 * a range test or a regular expression.
 */
export function isSupportedContractVersion(contractVersion:string):boolean{
  return FACADE_SUPPORTED_CONTRACTS.includes(contractVersion);
}
/** The API version this façade speaks. */
export const FACADE_API_VERSION = "agent.v1";

/**
 * The Host answered, but it speaks a different contract.
 *
 * This is refused before any write is sent: sending a `cp-a0-r4` payload to a Host
 * that expects something else is how a request ends up half-understood.
 */
export class HandshakeMismatchError extends Error {
  constructor(readonly apiVersion: string, readonly contractVersion: string) {
    super("The host speaks a different contract version.");
    this.name = "HandshakeMismatchError";
  }
}

/**
 * The Host answered, but not with an instance the contract describes.
 *
 * This is **not** a version mismatch. A Host that says in so many words that it
 * speaks another contract is refused as `CAPABILITY_UNAVAILABLE`; a Host that answers
 * with an empty body, with something that is not JSON, with a payload that is not an
 * object, or with a payload whose version fields are missing or are not strings, has
 * not said anything about its contract at all. Its answer is malformed, and a
 * malformed answer is an internal fault: it is not retryable, and the operator has to
 * look at the Host's logs.
 *
 * The same envelope is used for an instance whose version strings are accepted but
 * whose remaining fields do not satisfy the frozen `Instance` schema. That is the
 * envelope the adapter's own validated path has always answered with, and the two
 * paths have to agree: a client must not see one failure as retryable and the same
 * failure as not.
 */
export class MalformedHostInstanceError extends Error {
  constructor(readonly reason: string) {
    super("The host did not return an instance the contract describes.");
    this.name = "MalformedHostInstanceError";
  }
}

/** The façade was asked for something it has not been configured to serve. */
export class FacadeConfigurationError extends Error {
  constructor(readonly reason: string, message: string) {
    super(message);
    this.name = "FacadeConfigurationError";
  }
}

export interface McpFacadeOptions {
  /** The Host's application ports. */
  readonly ports: ApplicationPorts;
  /**
   * An explicit, already-verified handshake.
   *
   * MAIN may inject this when it has already verified the instance (for example
   * during composition) instead of letting the façade read the `instance` route.
   * The injected value is verified against the same rules either way: the frozen
   * `Instance` schema, the API version and the contract version.
   */
  readonly handshake?: () => Promise<Instance>;
  /**
   * The filter digest the events-snapshot resource uses when its URI carries none.
   *
   * This is MAIN's policy, and it is required for that one resource only: the
   * digest identifies the filter a client's view is built on, and the façade does
   * not get to invent one. Without it the snapshot resource answers with a
   * configuration failure, while the discovery and read tools keep working.
   */
  readonly filterDigest?: string;
  readonly serverName?: string;
  readonly serverVersion?: string;
  /**
   * The reviewed adjunct resources.
   *
   * They are NOT in the frozen registry and they are counted separately from it. The
   * façade serves them next to the frozen ones with the same handshake, the same
   * credential and the same bounded read; they simply have their own validator.
   */
  readonly adjunctResources?: readonly AdjunctResourceView[];
  readonly workflowRoutePorts?: Readonly<Record<string, (input: unknown) => Promise<unknown>>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The tool definitions the façade advertises, in registry order. */
export function buildToolDefinitions(): Tool[] {
  return exposedToolRoutes().map((route) => ({
    name: route.tool as string,
    description: toolDescription(route),
    inputSchema: toolInputSchema(route) as unknown as Tool["inputSchema"],
  }));
}

/** A compact, safe description of why a payload was rejected. */
function describeValidationFailure(route: AgentRouteView, error: unknown): string {
  if (error instanceof AgentContractError) {
    if (error.violations.length === 0) {
      return `The route ${route.id} does not accept arguments.`;
    }
    const details = error.violations
      .slice(0, 8)
      .map((violation) => `${violation.instancePath === "" ? "/" : violation.instancePath}:${violation.keyword}`)
      .join(", ");
    return `The input for ${route.id} does not match the ${route.input} contract (${details}).`;
  }
  return `The input for ${route.id} could not be validated.`;
}

/**
 * Check that an envelope really is a contract error before it crosses the protocol.
 *
 * The façade receives envelopes from two places — the Host client and its own
 * refusals — and both are supposed to produce contract errors. One that does not is
 * a fault, and it is reported as an internal error rather than passed on as
 * something the client would try to interpret.
 */
function checkedEnvelope(envelope: AgentError, correlationId: string): AgentError {
  try {
    return validateAgentDefinition<AgentError>("Error", envelope);
  } catch {
    return buildAgentError({
      code: "INTERNAL_ERROR",
      message: "The failure could not be expressed as a contract error.",
      correlation_id: correlationId,
    });
  }
}

function errorResult(envelope: AgentError, correlationId: string): CallToolResult {
  const checked = checkedEnvelope(envelope, correlationId);
  return {
    content: [{ type: "text", text: checked.message }],
    structuredContent: checked as unknown as Record<string, unknown>,
    isError: true,
  };
}

/**
 * Project a route output into the payload a resource read returns.
 *
 * The registry states the projection for the jobs resource explicitly: "active_jobs
 * plus context identity; not a bare array". A bare array would lose the project the
 * jobs belong to, and a client that re-reads it cannot tell which project it is
 * looking at.
 */
export function projectResourcePayload(resourceUri: string, output: unknown): unknown {
  if (resourceUri.endsWith("/jobs")) {
    const context = output as Context;
    return {
      project_id: context.project_id,
      project_revision: context.project_revision,
      snapshot_id: context.snapshot_id,
      source_digest: context.source_digest,
      active_jobs: context.active_jobs,
    };
  }
  return output;
}

/** The query parameters the events-snapshot resource accepts. */
const SNAPSHOT_QUERY_PARAMETERS: ReadonlySet<string> = new Set([
  "filter_digest",
  "cursor",
  "last_event_id",
]);

/**
 * Build the MCP server.
 *
 * The server is returned unconnected; the caller attaches the transport. That keeps
 * the stdio wiring in one place and lets the tests drive the same server over an
 * in-memory transport.
 */
export function createMcpServer(options: McpFacadeOptions): Server {
  const ports = options.ports as unknown as Record<string, (input: unknown) => Promise<unknown>>;
  let inFlight: Promise<Instance> | undefined;

  /**
   * The Host's instance, as the Host reported it.
   *
   * The HTTP adapter publishes the instance it read under `RAW_INSTANCE_ACCESSOR`,
   * so the version fields are read **before** the local `Instance` validation runs: a
   * Host that speaks another contract is a version mismatch, not a malformed
   * instance, and the two are answered differently. A port object that does not
   * publish it — an in-process Host, or a proxy over one — is read through the
   * `instance` route as before.
   */
  async function readInstance(): Promise<unknown> {
    if (Object.prototype.hasOwnProperty.call(ports, RAW_INSTANCE_ACCESSOR)) {
      const reader = (ports as unknown as Record<symbol, unknown>)[RAW_INSTANCE_ACCESSOR];
      if (typeof reader === "function") return await (reader as () => Promise<unknown>)();
    }
    return await ports["instance"]!(undefined);
  }

  /**
   * Verify the Host's contract version before a dispatch.
   *
   * The handshake is **not** memoised. A Host can be replaced under a façade that
   * is still connected — restarted, upgraded, or taken over by another process —
   * and a remembered "the contract was fine an hour ago" would let the façade keep
   * dispatching to a Host it has never spoken to. Every non-instance dispatch is
   * therefore preceded by a fresh handshake, and a dispatch to a replaced Host
   * fails closed.
   *
   * Concurrent dispatches share one handshake in flight, so a burst of parallel
   * calls does not turn into a burst of instance reads, but the result is never
   * kept for later.
   */
  async function ensureHandshake(): Promise<Instance> {
    if (inFlight !== undefined) {
      return await inFlight;
    }
    const attempt = (async () => {
      const raw = options.handshake !== undefined
        ? await options.handshake()
        : await readInstance();
      // The versions are read before the schema is applied, so a Host that speaks
      // another contract is refused as a version mismatch rather than as a malformed
      // instance: the two need different answers.
      //
      // An answer that carries no usable version at all is not a version mismatch
      // either: an empty body, a body that is not JSON, a payload that is not an
      // object, and a payload whose version fields are missing or are not strings
      // are all a malformed instance, and they are reported as one.
      if (!isRecord(raw)) {
        throw new MalformedHostInstanceError("The host did not return an instance.");
      }
      const apiVersion = raw["api_version"];
      const contractVersion = raw["contract_version"];
      if (typeof apiVersion !== "string" || typeof contractVersion !== "string") {
        throw new MalformedHostInstanceError("The host returned an instance without a usable contract version.");
      }
      if (apiVersion !== FACADE_API_VERSION || !isSupportedContractVersion(contractVersion)) {
        throw new HandshakeMismatchError(apiVersion, contractVersion);
      }
      // The version is accepted. The rest of the instance is still validated in full,
      // and a failure here is the malformed-output failure the adapter's validated
      // path reports: not retryable, and the operator has to look at the Host's logs.
      try {
        return validateAgentRouteOutput("instance", raw);
      } catch {
        throw new MalformedHostInstanceError(
          "The host response for instance did not match the Instance contract.",
        );
      }
    })();
    inFlight = attempt;
    try {
      return await attempt;
    } finally {
      if (inFlight === attempt) inFlight = undefined;
    }
  }

  /** The envelope for a failure that happened before or outside a dispatch. */
  function envelopeForUnexpected(error: unknown, correlationId: string, context: string): AgentError {
    if (error instanceof HandshakeMismatchError) {
      return buildAgentError({
        code: "CAPABILITY_UNAVAILABLE",
        message: "The host speaks a different contract version than this facade.",
        correlation_id: correlationId,
        retryable: false,
        next_actions: ["check_host_contract_version"],
      });
    }
    if (error instanceof MalformedHostInstanceError) {
      // The same envelope the adapter's validated path answers with: an internal
      // fault, not retryable, and the operator has to look at the Host's logs.
      return buildAgentError({
        code: "INTERNAL_ERROR",
        message: error.reason,
        correlation_id: correlationId,
        retryable: false,
        next_actions: ["check_host_logs"],
      });
    }
    if (error instanceof FacadeConfigurationError) {
      return errorFromConfiguration(error.message, correlationId);
    }
    if (error instanceof HostCallError) {
      return error.envelope;
    }
    return buildAgentError({
      code: "INTERNAL_ERROR",
      message: context,
      correlation_id: correlationId,
    });
  }

  const server = new Server(
    {
      name: options.serverName ?? MCP_SERVER_NAME,
      version: options.serverVersion ?? MCP_SERVER_VERSION,
    },
    {
      capabilities: { tools: {}, resources: {} },
      instructions: [
        "Narralens exposes the frozen agent.v1 registry over MCP.",
        "Tools are exactly the registry's routes that carry a tool name; the trusted-UI",
        "and native-bridge routes are not exposed and must be completed in the workbench.",
        "The facade verifies the host's contract version before it dispatches anything.",
        "Every error is the contract's Error envelope: read its code and next_actions",
        "before retrying. CURSOR_EXPIRED means resynchronise, not retry.",
        "PROVIDER_RESULT_UNKNOWN means a write may or may not have been applied:",
        "read the facts back under the original idempotency key before doing anything.",
      ].join(" "),
    },
  );

  const routeOperationIds = Object.keys(WORKFLOW_ROUTE_OPERATIONS).filter(isWorkflowRouteOperation);
  const canReuseRoutes = (instance: Instance) => instance.capabilities.some(
    c => c.id === 'workflow_route_reuse' && c.version === 1 && c.state === 'available',
  );
  server.setRequestHandler(ListToolsRequestSchema, async (): Promise<ListToolsResult> => {
    const tools = buildToolDefinitions();
    if (!options.workflowRoutePorts || !await ensureHandshake().then(canReuseRoutes, () => false)) return { tools };
    for (const id of routeOperationIds) {
      const { tool, input } = WORKFLOW_ROUTE_OPERATIONS[id];
      if (tool && Object.hasOwn(options.workflowRoutePorts, id)) {
        tools.push({ name:tool, description:`${id} for a reusable personal workflow. Execution requires its own authorization.`,
          inputSchema:inlineAgentSchema(input) as Tool['inputSchema'] });
      }
    }
    return { tools };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
    const correlationId = randomUUID();
    const name = request.params.name;
    const route = routeByToolName(name);
    const adjunct = options.workflowRoutePorts && routeOperationIds.find(id => WORKFLOW_ROUTE_OPERATIONS[id].tool === name);
    if (adjunct && options.workflowRoutePorts && Object.hasOwn(options.workflowRoutePorts, adjunct)) {
      try {
        const input = validateWorkflowRouteInput(adjunct, request.params.arguments ?? {});
        if (!canReuseRoutes(await ensureHandshake())) {
          return errorResult(buildAgentError({ code:'CAPABILITY_UNAVAILABLE', message:'The Host does not expose reusable workflow routes.', correlation_id:correlationId }), correlationId);
        }
        const output = validateWorkflowRouteOutput(adjunct, await options.workflowRoutePorts[adjunct]!(input));
        const structured = output as unknown as Record<string, unknown>;
        return { content:[{type:'text',text:JSON.stringify(structured)}], structuredContent:structured };
      } catch (error) {
        const envelope = error instanceof AgentContractError
          ? buildAgentError({ code:'INVALID_REQUEST', message:'Invalid workflow route request.', correlation_id:correlationId })
          : envelopeForUnexpected(error, correlationId, `The tool ${name} failed unexpectedly.`);
        return errorResult(envelope, correlationId);
      }
    }
    if (route === null) {
      return errorResult(buildAgentError({
        code: "INVALID_REQUEST",
        message: `Unknown tool ${name}.`,
        correlation_id: correlationId,
      }), correlationId);
    }
    const args = request.params.arguments;

    let input: unknown;
    try {
      if (route.input === null) {
        // A route without input accepts nothing. An empty argument object is the
        // same as no arguments, because that is what MCP clients send; anything
        // else is a contract violation.
        if (args !== undefined && Object.keys(args).length > 0) {
          throw new AgentContractError("no-input", []);
        }
        input = undefined;
      } else {
        input = validateAgentRouteInput(route.id, args ?? {});
      }
    } catch (error) {
      return errorResult(buildAgentError({
        code: "INVALID_REQUEST",
        message: describeValidationFailure(route, error),
        correlation_id: correlationId,
      }), correlationId);
    }

    // The handshake covers every dispatch except the instance route itself.
    if (route.id !== "instance") {
      try {
        const instance = await ensureHandshake();
        if (route.id === 'intake.put' && isRecord(input) && isRecord(input['brief'])
            && input['brief']['intake_profile'] === 'chaptered_research'
            && (!['cp-a0-r4+research-intake-v1','cp-a0-r4+research-v1'].includes(instance.contract_version)
                || !instance.capabilities.some(c => c.id === 'research_intake' && c.version === 1 && c.state === 'available'))) {
          return errorResult(buildAgentError({code:'CAPABILITY_UNAVAILABLE',message:'The Host does not support research content intake.',correlation_id:correlationId}),correlationId);
        }
        if(route.id==='workflow.run.prepare'&&isRecord(input)&&input['template_id']==='personal-research-film'
          &&(instance.contract_version!=='cp-a0-r4+research-v1'||!instance.capabilities.some(c=>c.id==='research_workflow'&&c.version===1&&c.state==='available')))
          return errorResult(buildAgentError({code:'CAPABILITY_UNAVAILABLE',message:'The Host does not expose the research execution profile.',correlation_id:correlationId}),correlationId);
      } catch (error) {
        return errorResult(envelopeForUnexpected(
          error,
          correlationId,
          `The host contract could not be verified before ${route.id}.`,
        ), correlationId);
      }
    }

    try {
      const output = await ports[route.id]!(input);
      // The output is validated here as well as in the HTTP client, so the guarantee
      // holds for an in-process port too: a client never receives a value that is
      // not the contract's output for this route.
      const validated = validateAgentRouteOutput(route.id, output);
      const structured = validated as unknown as Record<string, unknown>;
      return {
        content: [{ type: "text", text: JSON.stringify(structured) }],
        structuredContent: structured,
      };
    } catch (error) {
      return errorResult(envelopeForUnexpected(
        error,
        correlationId,
        `The tool ${name} failed unexpectedly.`,
      ), correlationId);
    }
  });

  server.setRequestHandler(ListResourcesRequestSchema, async (): Promise<ListResourcesResult> => ({
    resources: [
      ...AGENT_RESOURCES
        .filter((resource) => !isResourceTemplate(resource.uri))
        .map((resource) => ({
          uri: resource.uri,
          name: resource.uri,
          description: `Narralens ${resource.output} for ${resource.source}.`,
          mimeType: "application/json",
        })),
      ...(options.adjunctResources ?? [])
        .filter((resource) => !isResourceTemplate(resource.uri))
        .map((resource) => ({
          uri: resource.uri,
          name: resource.uri,
          description: resource.description,
          mimeType: resource.mimeType,
        })),
    ],
  }));

  server.setRequestHandler(ListResourceTemplatesRequestSchema, async (): Promise<ListResourceTemplatesResult> => ({
    resourceTemplates: [
      ...AGENT_RESOURCES
        .filter((resource) => isResourceTemplate(resource.uri))
        .map((resource) => ({
          uriTemplate: resource.uri,
          name: resource.uri,
          description: [
            `Narralens ${resource.output} for ${resource.source}.`,
            resource.projection === null ? "" : `Projection: ${resource.projection}.`,
          ].filter((part) => part.length > 0).join(" "),
          mimeType: "application/json",
        })),
      ...(options.adjunctResources ?? [])
        .filter((resource) => isResourceTemplate(resource.uri))
        .map((resource) => ({
          uriTemplate: resource.uri,
          name: resource.uri,
          description: resource.description,
          mimeType: resource.mimeType,
        })),
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request): Promise<ReadResourceResult> => {
    const correlationId = randomUUID();
    const rawUri = request.params.uri;

    // The URI is parsed once, and strictly. A fragment has no meaning on a
    // resource URI, and the query is everything after the *first* question mark:
    // splitting on every question mark would silently drop the tail of a URI that
    // carries one.
    if (rawUri.includes("#")) {
      return {
        contents: [{
          uri: rawUri,
          mimeType: "application/json",
          text: JSON.stringify(errorFromInvalidRequest(
            "The resource URI must not carry a fragment.",
            correlationId,
          )),
        }],
      };
    }
    const questionMark = rawUri.indexOf("?");
    const uriPath = questionMark === -1 ? rawUri : rawUri.slice(0, questionMark);
    const query = questionMark === -1 ? "" : rawUri.slice(questionMark + 1);

    const adjunct = matchAdjunctResourceUri(uriPath, options.adjunctResources ?? []);
    if (adjunct !== null) {
      let adjunctProjectId: string;
      try {
        adjunctProjectId = adjunct.projectId === null ? "" : decodeURIComponent(adjunct.projectId);
      } catch {
        return {
          contents: [{
            uri: rawUri,
            mimeType: "application/json",
            text: JSON.stringify(errorFromInvalidRequest(
              "The resource URI could not be decoded.",
              correlationId,
            )),
          }],
        };
      }
      const adjunctQuery = new URLSearchParams(query);
      for (const key of adjunctQuery.keys()) {
        if (key !== "limit" && key !== "cursor") {
          return {
            contents: [{
              uri: rawUri,
              mimeType: "application/json",
              text: JSON.stringify(errorFromInvalidRequest(
                `The resource ${uriPath} does not accept the query parameter ${key}.`,
                correlationId,
              )),
            }],
          };
        }
      }
      try {
        await ensureHandshake();
      } catch (error) {
        return {
          contents: [{
            uri: rawUri,
            mimeType: "application/json",
            text: JSON.stringify(envelopeForUnexpected(
              error,
              correlationId,
              `The host contract could not be verified before reading ${uriPath}.`,
            )),
          }],
        };
      }
      try {
        const output = await adjunct.resource.read(adjunctProjectId, adjunctQuery);
        return {
          contents: [{
            uri: rawUri,
            mimeType: adjunct.resource.mimeType,
            text: JSON.stringify(output),
          }],
        };
      } catch (error) {
        return {
          contents: [{
            uri: rawUri,
            mimeType: "application/json",
            text: JSON.stringify(envelopeForUnexpected(
              error,
              correlationId,
              `The resource ${uriPath} could not be read.`,
            )),
          }],
        };
      }
    }

    const match = matchResourceUri(uriPath);
    if (match === null) {
      return {
        contents: [{
          uri: rawUri,
          mimeType: "application/json",
          text: JSON.stringify(errorFromInvalidRequest(`Unknown resource ${uriPath}.`, correlationId)),
        }],
      };
    }
    const route = routeById(match.resource.source);

    // A percent-decode failure is a client error, not a crash: the URI is what the
    // client sent, and refusing it is an answer. The decode happens here, exactly
    // once, inside the error handling.
    let projectId: string;
    try {
      projectId = match.projectId === null ? "" : decodeURIComponent(match.projectId);
    } catch {
      return {
        contents: [{
          uri: rawUri,
          mimeType: "application/json",
          text: JSON.stringify(errorFromInvalidRequest(
            "The resource URI could not be decoded.",
            correlationId,
          )),
        }],
      };
    }

    const parameters = new URLSearchParams(query);
    const allowed = route.id === "events.snapshot" ? SNAPSHOT_QUERY_PARAMETERS : new Set<string>();
    const seen = new Set<string>();
    for (const key of parameters.keys()) {
      if (seen.has(key)) {
        // A repeated parameter has two values, and taking the first one silently
        // would answer a different question from the one that was asked.
        return {
          contents: [{
            uri: rawUri,
            mimeType: "application/json",
            text: JSON.stringify(errorFromInvalidRequest(
              `The resource ${uriPath} was given the query parameter ${key} more than once.`,
              correlationId,
            )),
          }],
        };
      }
      seen.add(key);
      if (!allowed.has(key)) {
        return {
          contents: [{
            uri: rawUri,
            mimeType: "application/json",
            text: JSON.stringify(errorFromInvalidRequest(
              `The resource ${uriPath} does not accept the query parameter ${key}.`,
              correlationId,
            )),
          }],
        };
      }
    }

    let input: unknown;
    try {
      if (route.input === null) {
        input = undefined;
      } else if (route.id === "events.snapshot") {
        const provided = parameters.get("filter_digest");
        if (provided !== null && provided.length === 0) {
          // The client sent an empty digest. That is a malformed value, not a
          // missing policy, and the two are answered differently.
          throw new AgentContractError("CursorRead", []);
        }
        const filterDigest = provided ?? options.filterDigest;
        if (filterDigest === undefined || filterDigest.length === 0) {
          // The digest identifies the filter the snapshot is built on. The façade
          // will not invent one, so this is a configuration failure — and it is a
          // failure of one resource, not of the whole façade.
          throw new FacadeConfigurationError(
            "filter_digest_not_configured",
            "The events-snapshot resource needs a filter digest, and none is configured.",
          );
        }
        input = {
          project_id: projectId,
          filter_digest: filterDigest,
          cursor: parameters.get("cursor"),
          last_event_id: parameters.get("last_event_id"),
        };
      } else {
        input = { project_id: projectId };
      }
      // The input is validated before the port is called: a malformed project id or
      // a malformed cursor must never reach the Host.
      input = validateAgentRouteInput(route.id, input);
    } catch (error) {
      const envelope = error instanceof FacadeConfigurationError
        ? errorFromConfiguration(error.message, correlationId)
        : buildAgentError({
          code: "INVALID_REQUEST",
          message: describeValidationFailure(route, error),
          correlation_id: correlationId,
        });
      return {
        contents: [{
          uri: rawUri,
          mimeType: "application/json",
          text: JSON.stringify(envelope),
        }],
      };
    }

    try {
      await ensureHandshake();
    } catch (error) {
      return {
        contents: [{
          uri: rawUri,
          mimeType: "application/json",
          text: JSON.stringify(envelopeForUnexpected(
            error,
            correlationId,
            `The host contract could not be verified before reading ${uriPath}.`,
          )),
        }],
      };
    }

    try {
      const output = validateAgentRouteOutput(route.id, await ports[route.id]!(input));
      return {
        contents: [{
          uri: rawUri,
          mimeType: "application/json",
          text: JSON.stringify(projectResourcePayload(uriPath, output)),
        }],
      };
    } catch (error) {
      return {
        contents: [{
          uri: rawUri,
          mimeType: "application/json",
          text: JSON.stringify(envelopeForUnexpected(
            error,
            correlationId,
            `The resource ${uriPath} could not be read.`,
          )),
        }],
      };
    }
  });

  return server;
}

/** True when a value looks like the contract's error envelope. */
export function isAgentErrorEnvelope(value: unknown): value is AgentError {
  return isRecord(value) && value["schema_version"] === "agent.v1" && typeof value["code"] === "string";
}
