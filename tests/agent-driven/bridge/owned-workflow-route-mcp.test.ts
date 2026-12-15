/**
 * NL-009: the private owned-runtime MCP entry (`tools/agent-mcp.ts`) carries the same
 * reviewed workflow-route tools the legacy stdio entry already carries.
 *
 * What this proves, and what it does not:
 *
 * - The entry is spawned as a child process exactly the way an MCP client spawns it,
 *   over a real stdio transport, and it discovers its Host through its own private
 *   runtime root rather than through the environment.
 * - The base tool allowlist, the local-material adjunct resource and the
 *   generation-change refusal are unchanged.
 * - The four route tools are discoverable **only** once the Host itself announces the
 *   `workflow_route_reuse` capability, and a route tool call really reaches the Host
 *   on the contract's path with the private runtime credential.
 * - `workflow.route.publish` carries no tool name, so it stays a workbench trusted
 *   action: it is not advertised and it is not callable here.
 *
 * The Host is a small loopback stand-in. This is a bounded module-level regression for
 * the wiring; it is **not** the dual-driver acceptance, which needs the production
 * Host, a real Codex/ClaudeCode driver and the real credential issuance path.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Instance } from "../../../src/contracts/agent-driven-types.js";
import { exposedToolNames } from "../../../src/mcp/index.js";
import {
  initialInstanceId,
  processStart,
  runtimeRoot,
  writePrivateJson,
} from "../../../src/host/agent-driven/owned-runtime.js";

/**
 * The child is loaded through the repository's own `tsx`, which takes a few seconds
 * on this filesystem; the bound fits the slowest thing these cases do.
 */
const STDIO_TIMEOUT_MS = 60_000;

const require = createRequire(import.meta.url);
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const entry = resolve(repositoryRoot, "tools", "agent-mcp.ts");

/** A stand-in credential for a stand-in Host. Nothing here reads a production secret. */
const TOKEN = "k".repeat(43);

const BASE_CAPABILITY: Instance["capabilities"][number] = {
  id: "narralens_capabilities",
  version: 1,
  state: "available",
  reason: "registered",
};
const ROUTE_CAPABILITY: Instance["capabilities"][number] = {
  id: "workflow_route_reuse",
  version: 1,
  state: "available",
  reason: "registered_personal_workflow_route_api",
};

const ROUTE_TOOL_NAMES = [
  "narralens_workflow_route_list",
  "narralens_workflow_route_prepare",
  "narralens_workflow_route_read",
  "narralens_workflow_route_save",
] as const;

function instancePayload(advertiseRouteReuse: boolean): Instance {
  return {
    instance_id: "narralens-a",
    generation: 1,
    api_version: "agent.v1",
    contract_version: "cp-a0-r4",
    capabilities: advertiseRouteReuse ? [BASE_CAPABILITY, ROUTE_CAPABILITY] : [BASE_CAPABILITY],
    health: "ready",
  };
}

function resolveLoader(): string {
  try {
    return require.resolve("tsx/esm");
  } catch {
    throw new Error(
      "the repository dependencies are not installed: run 'pnpm install --offline --frozen-lockfile' "
      + "in the repository root before running the owned-runtime stdio case",
    );
  }
}

interface RecordedRequest {
  readonly method: string;
  readonly url: string;
  readonly authorization: string;
  readonly body: string;
}

/** A loopback stand-in for the Host. It records what the façade actually sent. */
class FakeHost {
  readonly requests: RecordedRequest[] = [];
  /** Whether this Host announces the reusable workflow-route capability. */
  advertiseRouteReuse = false;
  #server: Server | null = null;
  #port = 0;

  get port(): number {
    return this.#port;
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.#port}`;
  }

  async start(port = 0): Promise<void> {
    this.#server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        this.requests.push({
          method: request.method ?? "GET",
          url: request.url ?? "",
          authorization: request.headers["authorization"] ?? "",
          body,
        });
        const path = (request.url ?? "").split("?")[0] ?? "";
        const payload = path === "/api/agent/v1/instance"
          ? instancePayload(this.advertiseRouteReuse)
          : path === "/api/agent/v1/workflow-routes/list" && request.method === "POST"
            ? { routes: [] }
            : null;
        if (payload === null) {
          response.writeHead(404, { "content-type": "application/json" });
          response.end(JSON.stringify({
            schema_version: "agent.v1",
            correlation_id: "fake-host",
            code: "NOT_FOUND",
            http_status: 404,
            message: "No such route.",
            retryable: false,
            next_actions: ["check_identifier"],
          }));
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(payload));
      });
    });
    await new Promise<void>((resolvePromise) => {
      this.#server?.listen(port, "127.0.0.1", () => resolvePromise());
    });
    const address = this.#server.address();
    this.#port = typeof address === "object" && address !== null ? address.port : port;
  }

  async stop(): Promise<void> {
    const server = this.#server;
    this.#server = null;
    if (server === null) return;
    await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
  }
}

function childEnvironment(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  // The owned entry takes no environment credential; it reads its own private root.
  delete env["NARRALENS_HOST_URL"];
  delete env["NARRALENS_HOST_TOKEN"];
  return env;
}

async function spawnClient(root: string): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", resolveLoader(), entry, "--root", root],
    cwd: repositoryRoot,
    env: childEnvironment(),
    stderr: "inherit",
  });
  const client = new Client({ name: "narralens-owned-mcp-case", version: "1.0.0" }, { capabilities: {} });
  await client.connect(transport);
  return client;
}

const host = new FakeHost();
let loaderResolved = true;
let root = "";

/**
 * Publish the private runtime files the entry reads.
 *
 * The state file names this very test process as the listening instance, so the
 * entry's own liveness and identity checks are exercised for real rather than stubbed.
 */
async function publishRuntime(generation: number): Promise<void> {
  const instance_id = initialInstanceId(root);
  await writePrivateJson(root, "instance.json", {
    format: "narralens.agent-runtime@1",
    instance_id,
    generation,
    pid: process.pid,
    process_start: processStart(process.pid),
    started_at: new Date().toISOString(),
    state: "listening",
    origin: host.baseUrl,
  });
  await writePrivateJson(root, "connection.json", {
    format: "narralens.agent-connection@1",
    instance_id,
    generation,
    origin: host.baseUrl,
    token: TOKEN,
    expires_at: Date.now() + 600_000,
  });
}

beforeAll(async () => {
  try {
    resolveLoader();
  } catch {
    loaderResolved = false;
  }
  await host.start();
  root = runtimeRoot(mkdtempSync(join(realpathSync(tmpdir()), "narralens-owned-mcp-")));
  await publishRuntime(1);
});

afterAll(async () => {
  await host.stop();
  if (root !== "") rmSync(root, { recursive: true, force: true });
});

describe("NL-009 owned-runtime MCP entry", () => {
  it("keeps the base allowlist and the local-material resource, and adds the four route tools once the Host announces the capability", async () => {
    expect(loaderResolved, "tsx must be installed for the stdio case").toBe(true);
    host.advertiseRouteReuse = true;
    const client = await spawnClient(root);
    try {
      const names = (await client.listTools()).tools.map((tool) => tool.name);
      const baseline = exposedToolNames();
      expect(baseline).toEqual(expect.arrayContaining(["narralens_chapter_index_read", "narralens_feedback_read"]));
      expect(names).toHaveLength(baseline.length + 4);
      expect(names.filter((name) => !name.startsWith("narralens_workflow_route_")).sort())
        .toEqual([...baseline].sort());
      expect(names.filter((name) => name.startsWith("narralens_workflow_route_")).sort())
        .toEqual([...ROUTE_TOOL_NAMES].sort());
      // Publication stays a workbench trusted action: it has no tool at all.
      expect(names.some((name) => name.includes("publish"))).toBe(false);

      const templates = await client.listResourceTemplates();
      expect(templates.resourceTemplates.map((template) => template.uriTemplate))
        .toContain("narralens://projects/{id}/local-assets");
    } finally {
      await client.close();
    }
  }, STDIO_TIMEOUT_MS);

  it("hides the route tools when the Host does not announce the capability", async () => {
    host.advertiseRouteReuse = false;
    const client = await spawnClient(root);
    try {
      const names = (await client.listTools()).tools.map((tool) => tool.name);
      expect(names).toHaveLength(exposedToolNames().length);
      expect(names.sort()).toEqual([...exposedToolNames()].sort());
      expect(names.some((name) => name.startsWith("narralens_workflow_route_"))).toBe(false);
    } finally {
      await client.close();
      host.advertiseRouteReuse = true;
    }
  }, STDIO_TIMEOUT_MS);

  it("reaches the contract's Host request path with the private runtime credential, and still refuses publication", async () => {
    host.advertiseRouteReuse = true;
    const before = host.requests.length;
    const client = await spawnClient(root);
    try {
      const result = await client.callTool({ name: "narralens_workflow_route_list", arguments: {} });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toEqual({ routes: [] });

      const recorded = host.requests.slice(before);
      // The handshake precedes the dispatch: the façade never dispatches blind.
      expect(recorded[0]?.url).toContain("/api/agent/v1/instance");
      const call = recorded.find((request) => request.url === "/api/agent/v1/workflow-routes/list");
      expect(call, "the route tool must have reached the host").toBeDefined();
      expect(call?.method).toBe("POST");
      expect(call?.authorization).toBe(`Bearer ${TOKEN}`);
      expect(JSON.parse(call?.body ?? "null")).toEqual({});

      const publish = await client.callTool({
        name: "narralens_workflow_route_publish",
        arguments: {
          template_id: `route-${"0".repeat(8)}-0000-4000-8000-000000000000`,
          expected_version: 1,
          definition_sha256: "a".repeat(64),
          idempotency_key: "publish-is-not-an-mcp-tool",
        },
      });
      expect(publish.isError).toBe(true);
      expect((publish.structuredContent as { code: string }).code).toBe("INVALID_REQUEST");
      expect(host.requests.some((request) => request.url.includes("workflow-routes/publish"))).toBe(false);
    } finally {
      await client.close();
    }
  }, STDIO_TIMEOUT_MS);

  it("still refuses an old connection after the runtime generation changes", async () => {
    const client = await spawnClient(root);
    try {
      const before = host.requests.length;
      await publishRuntime(2);
      const result = await client.callTool({ name: "narralens_capabilities" });
      expect(result.isError).toBe(true);
      expect((result.structuredContent as { code: string }).code).toBe("UNAUTHORIZED");
      // The refusal happens before anything is sent: the replaced credential never leaves.
      expect(host.requests.length).toBe(before);
    } finally {
      await client.close();
      await publishRuntime(1);
    }
  }, STDIO_TIMEOUT_MS);
});
