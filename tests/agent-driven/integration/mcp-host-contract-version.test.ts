/**
 * The production contract-version handshake, through the HTTP adapter.
 *
 * The frozen gate test (MAJOR 6) injects raw instance objects through fake ports.
 * The production composition does not: the stdio executable builds its ports with
 * `createHostApplicationPorts`, and every read of the instance goes through the local
 * `Instance` schema on the way out. An unsupported `contract_version` therefore used
 * to be rejected by that schema *before* `ensureHandshake` could classify it, and the
 * refusal the client saw was `INTERNAL_ERROR` — the answer for a malformed instance,
 * not for a Host that speaks another contract.
 *
 * These cases drive the production adapter itself: the real HTTP client, an injected
 * loopback fetch, and the real MCP server over a linked in-memory transport. What they
 * pin is the *ordering* and the *classification*:
 *
 * - the version fields are read before the instance schema is applied;
 * - an **explicit** unsupported version string is refused as `CAPABILITY_UNAVAILABLE`,
 *   before any business route is dispatched;
 * - an answer that carries **no usable version at all** — an empty body, a body that is
 *   not JSON, a payload that is not an object, a missing or wrongly typed version
 *   field — is a malformed Host instance: `INTERNAL_ERROR`, not retryable,
 *   `check_host_logs`;
 * - an accepted version whose remaining fields break the frozen `Instance` schema is
 *   the same malformed-output failure the adapter's validated path reports, with the
 *   same code, the same retryability and the same next actions.
 */

import { describe, it, expect } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createHostApplicationPorts } from '../../../src/mcp/host-application-ports.js';
import { createMcpServer } from '../../../src/mcp/mcp-server.js';
import type { ApplicationPorts } from '../../../src/contracts/agent-driven-types.js';

const BASE_URL = 'http://127.0.0.1:4173';
const INSTANCE_PATH = `${BASE_URL}/api/agent/v1/instance`;
const FEEDBACK_PATH = `${BASE_URL}/api/agent/v1/projects/p1/feedback`;

/** A Host that reports the reviewed instance and an empty feedback page. */
const INSTANCE = {
  instance_id: 'narralens-a',
  generation: 1,
  api_version: 'agent.v1',
  contract_version: 'cp-a0-r4+chapter-feedback-v1',
  capabilities: [{ id: 'chapter_feedback', version: 1, state: 'available', reason: 'registered' }],
  health: 'ready',
};

const FEEDBACK_PAGE = { items: [], next_after_feedback_id: null };

/** The refusal of a Host that says in so many words that it speaks another contract. */
const VERSION_MISMATCH = {
  code: 'CAPABILITY_UNAVAILABLE',
  retryable: false,
  next_actions: ['check_host_contract_version'],
};

/** The refusal of a Host whose answer is not an instance the contract describes. */
const MALFORMED_INSTANCE = {
  code: 'INTERNAL_ERROR',
  retryable: false,
  next_actions: ['check_host_logs'],
};

interface StubHost {
  readonly fetchImpl: typeof fetch;
  /** Every URL the adapter asked for, in order. */
  readonly requests: string[];
  /** Answer the instance route with `body` from now on. */
  answerInstance(body: unknown): void;
}

/**
 * A loopback Host that answers the instance route with `instance` and every other
 * read with `feedback`. The URL is recorded, so a case can prove that no route was
 * dispatched.
 *
 * A string `instance` is sent verbatim, so an empty body and a body that is not JSON
 * can be produced as well as an object.
 */
function stubHost(instance: unknown, feedback: unknown = FEEDBACK_PAGE): StubHost {
  const requests: string[] = [];
  let instanceBody: unknown = instance;
  const fetchImpl = (async (input: unknown) => {
    const url = String(input);
    requests.push(url);
    const body = url.startsWith(INSTANCE_PATH) ? instanceBody : feedback;
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(text, { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return {
    fetchImpl,
    requests,
    answerInstance: (body: unknown): void => { instanceBody = body; },
  };
}

/** The production ports, over the injected loopback fetch. */
function productionPorts(host: StubHost): ApplicationPorts {
  return createHostApplicationPorts({ baseUrl: BASE_URL, fetchImpl: host.fetchImpl });
}

/** The production façade over the production ports, on a linked transport pair. */
async function connect(ports: ApplicationPorts): Promise<Client> {
  const server = createMcpServer({ ports });
  const client = new Client({ name: 'production-handshake-test', version: '1.0.0' }, { capabilities: {} });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return client;
}

/** The contract error envelope a tool call answered with. */
function envelope(result: unknown): {
  code: string;
  message: string;
  retryable: boolean;
  next_actions: string[];
} {
  const answer = result as { content?: unknown; structuredContent?: unknown };
  const structured = answer.structuredContent as
    { code?: string; message?: string; retryable?: boolean; next_actions?: string[] } | undefined;
  if (structured !== undefined && structured !== null && typeof structured.code === 'string') {
    return {
      code: structured.code,
      message: structured.message ?? '',
      retryable: structured.retryable === true,
      next_actions: structured.next_actions ?? [],
    };
  }
  const content = Array.isArray(answer.content) ? answer.content : [];
  const first = content[0] as { text?: string } | undefined;
  const parsed = JSON.parse(first?.text ?? '{}') as {
    code: string;
    message: string;
    retryable: boolean;
    next_actions: string[];
  };
  return {
    code: parsed.code,
    message: parsed.message,
    retryable: parsed.retryable === true,
    next_actions: parsed.next_actions ?? [],
  };
}

/** Read the feedback page through the façade's read tool. */
async function readFeedback(client: Client) {
  return await client.callTool({
    name: 'narralens_feedback_read',
    arguments: { project_id: 'p1' },
  });
}

describe('the production handshake accepts an exact reviewed version', () => {
  it('accepts the exact chapter-feedback v1 and dispatches the route', async () => {
    const host = stubHost(INSTANCE);
    const client = await connect(productionPorts(host));
    try {
      const result = await readFeedback(client);
      expect(result.isError).toBeFalsy();
      expect((result.structuredContent as { items?: unknown[] }).items).toEqual([]);
      // The instance was read once, then the route was dispatched.
      expect(host.requests).toEqual([INSTANCE_PATH, FEEDBACK_PATH]);
    } finally {
      await client.close();
    }
  });

  it('still accepts the base version, so the prior behaviour is unchanged', async () => {
    const host = stubHost({ ...INSTANCE, contract_version: 'cp-a0-r4' });
    const client = await connect(productionPorts(host));
    try {
      const result = await readFeedback(client);
      expect(result.isError).toBeFalsy();
      expect(host.requests).toEqual([INSTANCE_PATH, FEEDBACK_PATH]);
    } finally {
      await client.close();
    }
  });
});

describe('the production handshake refuses an explicit unsupported version', () => {
  it('refuses an unsupported contract version before any route is dispatched', async () => {
    for (const contractVersion of [
      'cp-a0-r4+chapter-feedback-v2',
      'cp-a0-r4+chapter-feedback',
      'cp-a0-r4+chapter-feedback-v1-extra',
      'cp-a0-r5',
      'cp-a0-r4+unknown-v1',
    ]) {
      const host = stubHost({ ...INSTANCE, contract_version: contractVersion });
      const client = await connect(productionPorts(host));
      try {
        const result = await readFeedback(client);
        expect(result.isError, contractVersion).toBe(true);
        const refused = envelope(result);
        expect(refused.code, contractVersion).toBe(VERSION_MISMATCH.code);
        expect(refused.retryable, contractVersion).toBe(VERSION_MISMATCH.retryable);
        expect(refused.next_actions, contractVersion).toEqual(VERSION_MISMATCH.next_actions);
        // Only the instance was read. No route was dispatched.
        expect(host.requests, contractVersion).toEqual([INSTANCE_PATH]);
      } finally {
        await client.close();
      }
    }
  });

  it('refuses an unsupported api version before any route is dispatched', async () => {
    const host = stubHost({ ...INSTANCE, api_version: 'agent.v2' });
    const client = await connect(productionPorts(host));
    try {
      const result = await readFeedback(client);
      expect(result.isError).toBe(true);
      const refused = envelope(result);
      expect(refused.code).toBe(VERSION_MISMATCH.code);
      expect(refused.retryable).toBe(VERSION_MISMATCH.retryable);
      expect(refused.next_actions).toEqual(VERSION_MISMATCH.next_actions);
      expect(host.requests).toEqual([INSTANCE_PATH]);
    } finally {
      await client.close();
    }
  });

  it('recovers on the same facade once the host reports an accepted version', async () => {
    const host = stubHost({ ...INSTANCE, contract_version: 'cp-a0-r4+chapter-feedback-v2' });
    const client = await connect(productionPorts(host));
    try {
      const refused = await readFeedback(client);
      expect(refused.isError).toBe(true);
      expect(envelope(refused).code).toBe(VERSION_MISMATCH.code);
      expect(host.requests).toEqual([INSTANCE_PATH]);

      // The Host is replaced by one that speaks an accepted version. The handshake is
      // not remembered, so the next call reads the instance again and is served.
      host.answerInstance(INSTANCE);
      const accepted = await readFeedback(client);
      expect(accepted.isError).toBeFalsy();
      expect(host.requests).toEqual([INSTANCE_PATH, INSTANCE_PATH, FEEDBACK_PATH]);
    } finally {
      await client.close();
    }
  });
});

describe('the production handshake refuses a malformed host instance', () => {
  it('refuses an empty or unparseable instance body as a malformed instance', async () => {
    for (const body of ['', '   ', '<html>not json</html>', '{"api_version":']) {
      const host = stubHost(body);
      const client = await connect(productionPorts(host));
      try {
        const result = await readFeedback(client);
        expect(result.isError, body).toBe(true);
        const refused = envelope(result);
        expect(refused.code, body).toBe(MALFORMED_INSTANCE.code);
        expect(refused.retryable, body).toBe(MALFORMED_INSTANCE.retryable);
        expect(refused.next_actions, body).toEqual(MALFORMED_INSTANCE.next_actions);
        // Only the instance was read. No route was dispatched.
        expect(host.requests, body).toEqual([INSTANCE_PATH]);
      } finally {
        await client.close();
      }
    }
  });

  it('refuses an instance that is not an object as a malformed instance', async () => {
    for (const body of [null, 'a string', 42, true, ['agent.v1']]) {
      const host = stubHost(body);
      const client = await connect(productionPorts(host));
      try {
        const result = await readFeedback(client);
        expect(result.isError, JSON.stringify(body)).toBe(true);
        const refused = envelope(result);
        expect(refused.code, JSON.stringify(body)).toBe(MALFORMED_INSTANCE.code);
        expect(refused.retryable, JSON.stringify(body)).toBe(MALFORMED_INSTANCE.retryable);
        expect(refused.next_actions, JSON.stringify(body)).toEqual(MALFORMED_INSTANCE.next_actions);
        expect(host.requests, JSON.stringify(body)).toEqual([INSTANCE_PATH]);
      } finally {
        await client.close();
      }
    }
  });

  it('refuses a missing or wrongly typed version field as a malformed instance', async () => {
    const withoutApiVersion = { ...INSTANCE } as Record<string, unknown>;
    delete withoutApiVersion['api_version'];
    const withoutContractVersion = { ...INSTANCE } as Record<string, unknown>;
    delete withoutContractVersion['contract_version'];
    const cases: Record<string, unknown>[] = [
      withoutApiVersion,
      withoutContractVersion,
      { ...INSTANCE, api_version: 1 },
      { ...INSTANCE, api_version: null },
      { ...INSTANCE, api_version: ['agent.v1'] },
      { ...INSTANCE, contract_version: 1 },
      { ...INSTANCE, contract_version: null },
      { ...INSTANCE, contract_version: { value: 'cp-a0-r4' } },
    ];
    for (const body of cases) {
      const host = stubHost(body);
      const client = await connect(productionPorts(host));
      try {
        const result = await readFeedback(client);
        expect(result.isError, JSON.stringify(body)).toBe(true);
        const refused = envelope(result);
        expect(refused.code, JSON.stringify(body)).toBe(MALFORMED_INSTANCE.code);
        expect(refused.retryable, JSON.stringify(body)).toBe(MALFORMED_INSTANCE.retryable);
        expect(refused.next_actions, JSON.stringify(body)).toEqual(MALFORMED_INSTANCE.next_actions);
        expect(host.requests, JSON.stringify(body)).toEqual([INSTANCE_PATH]);
      } finally {
        await client.close();
      }
    }
  });

  it('refuses an accepted version with an invalid instance as a malformed instance', async () => {
    // The version is accepted, so the rest of the instance is validated: the answer
    // is the malformed-output failure the adapter's validated path reports, not a
    // version mismatch and not a generic retryable error.
    for (const body of [
      { ...INSTANCE, health: 'broken' },
      { ...INSTANCE, generation: 0 },
      { ...INSTANCE, extra: true },
      { ...INSTANCE, capabilities: [{ id: 'chapter_feedback' }] },
    ]) {
      const host = stubHost(body);
      const client = await connect(productionPorts(host));
      try {
        const result = await readFeedback(client);
        expect(result.isError, JSON.stringify(body)).toBe(true);
        const refused = envelope(result);
        expect(refused.code, JSON.stringify(body)).toBe(MALFORMED_INSTANCE.code);
        expect(refused.retryable, JSON.stringify(body)).toBe(MALFORMED_INSTANCE.retryable);
        expect(refused.next_actions, JSON.stringify(body)).toEqual(MALFORMED_INSTANCE.next_actions);
        expect(host.requests, JSON.stringify(body)).toEqual([INSTANCE_PATH]);
      } finally {
        await client.close();
      }
    }
  });
});
