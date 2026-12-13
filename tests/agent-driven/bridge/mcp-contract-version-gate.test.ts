/**
 * The MCP façade's contract-version gate (NL-013, MAJOR 6).
 *
 * The façade accepts a Host only when the Host's `contract_version` is one of the
 * reviewed exact spellings. The comparison is equality, never a prefix and never a
 * range, so a lookalike, an unknown and a future version are all refused in the
 * same way and none of them ever reaches a route.
 *
 * The chapter-feedback profile is the fourth reviewed additive profile of the frozen
 * CP-A0 base. Adding it to the allowlist does not open the research gates: the
 * research intake and the research workflow gates still name the research spellings
 * they named before, and those gates are proved here.
 */

import { describe, it, expect } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  FACADE_SUPPORTED_CONTRACTS,
  createMcpServer,
  isSupportedContractVersion,
} from '../../../src/mcp/mcp-server.js';
import { HostCallError } from '../../../src/mcp/host-application-ports.js';
import { prepareConversationBrief } from '../../../src/host/creative/conversation-brief-import.js';
import type { ApplicationPorts, Context, Instance } from '../../../src/contracts/agent-driven-types.js';

const INSTANCE = {
  instance_id: 'narralens-a',
  generation: 1,
  api_version: 'agent.v1',
  contract_version: 'cp-a0-r4',
  capabilities: [{ id: 'narralens_capabilities', version: 1, state: 'available', reason: 'registered' }],
  health: 'ready',
} satisfies Instance;

const CONTEXT = {
  project_id: 'p1',
  origin: 'created',
  project_revision: 1,
  control_revision: 1,
  snapshot_id: 'snap1',
  source_digest: 'a'.repeat(64),
  workflow_revision: 1,
  selection_version: 0,
  current_selection: null,
  active_jobs: [],
  artifacts: [],
  capabilities: [],
  next_actions: [],
  active_run: null,
  native_ack: null,
  native_sync: 'unknown',
} satisfies Context;

/** The exact spellings the façade speaks, in the order the frozen list names them. */
const ACCEPTED_CONTRACT_VERSIONS = [
  'cp-a0-r4',
  'cp-a0-r4+personal-v1',
  'cp-a0-r4+research-intake-v1',
  'cp-a0-r4+research-v1',
  'cp-a0-r4+chapter-feedback-v1',
];

/**
 * The versions that must be refused.
 *
 * The first group are lookalikes of the reviewed spellings, the second group are
 * versions nobody reviewed, and the third group are versions that do not exist yet.
 */
const REFUSED_CONTRACT_VERSIONS = [
  // lookalikes: a shorter name, another version number, another shape
  'cp-a0-r4+chapter-feedback',
  'cp-a0-r4+chapter-feedback-v2',
  'cp-a0-r4+chapter-feedback-v10',
  'cp-a0-r4+chapter-feedback-v1-extra',
  'cp-a0-r4+chapter-feedback-v1.1',
  'cp-a0-r4+chapter-feedback-v01',
  'cp-a0-r4+CHAPTER-FEEDBACK-V1',
  'cp-a0-r4+Chapter-Feedback-v1',
  'cp-a0-r4+chapter_feedback_v1',
  'cp-a0-r4+chapterfeedback-v1',
  ' cp-a0-r4+chapter-feedback-v1',
  'cp-a0-r4+chapter-feedback-v1 ',
  'cp-a0-r4+chapter-feedback-v1\n',
  // unknown: no such profile
  'cp-a0-r3',
  'cp-a0-r5',
  'cp-a0',
  'cp-a0-r4+',
  'cp-a0-r4+unknown-v1',
  'agent.v1',
  '',
  // future: a base or a profile that has not been reviewed
  'cp-a0-r5+chapter-feedback-v1',
  'cp-a0-r4+chapter-feedback-v2',
  'cp-a0-r4+personal-v2',
  'cp-a0-r4+research-intake-v2',
  'cp-a0-r4+research-v2',
];

/** A refusal that proves the request reached the Host. */
function reachedTheHost(): HostCallError {
  return new HostCallError({
    schema_version: 'agent.v1',
    correlation_id: 'test',
    code: 'NOT_FOUND',
    http_status: 404,
    message: 'The Host was reached.',
    retryable: false,
    next_actions: ['check_identifier'],
  });
}

interface Harness {
  readonly ports: ApplicationPorts;
  /** The routes the façade actually called, in order. */
  readonly calls: string[];
}

function fakePorts(responses: Record<string, unknown>): Harness {
  const calls: string[] = [];
  const ports = new Proxy({}, {
    get(_target: object, property: string | symbol) {
      const routeId = String(property);
      return async (input: unknown) => {
        calls.push(routeId);
        const response = responses[routeId];
        if (response === undefined) throw reachedTheHost();
        if (response instanceof Error) throw response;
        return response;
      };
    },
  }) as unknown as ApplicationPorts;
  return { ports, calls };
}

async function connect(ports: ApplicationPorts): Promise<Client> {
  const server = createMcpServer({ ports });
  const client = new Client({ name: 'contract-gate-test', version: '1.0.0' }, { capabilities: {} });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return client;
}

/** The contract error envelope a tool call answered with. */
function envelope(result: unknown): { code: string; message: string } {
  const answer = result as { content?: unknown; structuredContent?: unknown };
  const structured = answer.structuredContent as { code?: string; message?: string } | undefined;
  if (structured !== undefined && structured !== null && typeof structured.code === 'string') {
    return { code: structured.code, message: structured.message ?? '' };
  }
  const content = Array.isArray(answer.content) ? answer.content : [];
  const first = content[0] as { text?: string } | undefined;
  return JSON.parse(first?.text ?? '{}') as { code: string; message: string };
}

describe('the MCP contract-version gate', () => {
  it('names exactly the reviewed contract versions', () => {
    expect(FACADE_SUPPORTED_CONTRACTS).toEqual(ACCEPTED_CONTRACT_VERSIONS);
    for (const version of ACCEPTED_CONTRACT_VERSIONS) expect(isSupportedContractVersion(version), version).toBe(true);
  });

  it('refuses a lookalike, an unknown and a future version without a prefix or a range match', () => {
    for (const version of REFUSED_CONTRACT_VERSIONS) {
      expect(isSupportedContractVersion(version), version).toBe(false);
    }
    // The gate is equality, not a prefix test and not a range test.
    for (const version of FACADE_SUPPORTED_CONTRACTS) {
      expect(isSupportedContractVersion(`${version}+extra`), version).toBe(false);
      expect(isSupportedContractVersion(version.replace('cp-a0-r4', 'cp-a0-r3')), version).toBe(false);
      if (version.endsWith('-v1')) {
        expect(isSupportedContractVersion(version.replace(/-v1$/, '-v2')), version).toBe(false);
      }
    }
  });

  it('dispatches through every reviewed exact version', async () => {
    for (const version of ACCEPTED_CONTRACT_VERSIONS) {
      const { ports, calls } = fakePorts({
        instance: { ...INSTANCE, contract_version: version },
        'context.read': CONTEXT,
      });
      const client = await connect(ports);
      try {
        const result = await client.callTool({ name: 'narralens_context_read', arguments: { project_id: 'p1' } });
        expect(result.isError, version).toBeFalsy();
        expect(calls, version).toEqual(['instance', 'context.read']);
      } finally {
        await client.close();
      }
    }
  });

  it('refuses every lookalike, unknown and future version before any route is dispatched', async () => {
    for (const version of REFUSED_CONTRACT_VERSIONS) {
      const { ports, calls } = fakePorts({
        instance: { ...INSTANCE, contract_version: version },
        'context.read': CONTEXT,
      });
      const client = await connect(ports);
      try {
        const result = await client.callTool({ name: 'narralens_context_read', arguments: { project_id: 'p1' } });
        expect(result.isError, version).toBe(true);
        expect(envelope(result).code, version).toBe('CAPABILITY_UNAVAILABLE');
        // The instance was read to learn the version; no route was dispatched.
        expect(calls, version).toEqual(['instance']);
      } finally {
        await client.close();
      }
    }
  });
});

describe('the research gates the chapter-feedback profile does not open', () => {
  /** A conversation brief the research intake path accepts. */
  const RESEARCH_BRIEF = {
    format: 'narralens.conversation-video-brief@1',
    title: 'How a research film is made',
    intent: {
      central_question: 'How is a research film actually made?',
      audience: 'Viewers who follow the process',
      takeaway: 'The production pipeline is visible and testable.',
      tone: 'documentary',
      target_duration_seconds: 900,
    },
    user_voice: { positions: [], experiences: [], keep_phrases: [] },
    materials: [],
    decisions: [],
    constraints: { must_keep: [], must_avoid: [], visual_preferences: [], voice_intent: null },
    draft: { outline: [], script: null },
    open_questions: [],
    coverage: { scope: 'visible_conversation_only', limitations: [], omitted_private_details: [] },
  };

  const RESEARCH_INTAKE = prepareConversationBrief(RESEARCH_BRIEF, 'chaptered_research').intake_request!;

  const RESEARCH_RUN = {
    meta: { idempotency_key: 'workflow-gate-test', correlation_id: 'workflow-gate-test' },
    project_id: 'project-1',
    intake_decision_id: 'decision-1',
    template_id: 'personal-research-film',
    template_version: 1,
    input_refs: [{ id: 'script', version: 1, sha256: 'a'.repeat(64) }],
    input_digest: 'a'.repeat(64),
    style_ref: { id: 'style', version: 1, sha256: 'b'.repeat(64) },
    content_type: 'chaptered_research',
    research_inputs: {
      sample: { script_ref: { id: 'sample-script', version: 1, sha256: 'a'.repeat(64) }, storyboard_ref: { id: 'sample-board', version: 1, sha256: 'b'.repeat(64) }, narration_asset_id: 'sample-voice' },
      first_chapter: { script_ref: { id: 'first-chapter-script', version: 1, sha256: 'a'.repeat(64) }, storyboard_ref: { id: 'first-chapter-board', version: 1, sha256: 'b'.repeat(64) }, narration_asset_id: 'first-chapter-voice' },
      chapters: { script_ref: { id: 'chapters-script', version: 1, sha256: 'a'.repeat(64) }, storyboard_ref: { id: 'chapters-board', version: 1, sha256: 'b'.repeat(64) }, narration_asset_id: 'chapters-voice' },
      first_chapter_paragraph_ids: ['p1'],
    },
  };

  const RESEARCH_CAPABILITIES = [
    { id: 'research_intake', version: 1, state: 'available' as const, reason: 'content_only' },
    { id: 'research_workflow', version: 1, state: 'available' as const, reason: 'research_content_storage' },
  ];

  it('still gates the research intake on the research spelling', async () => {
    for (const [version, expected] of [
      ['cp-a0-r4+research-intake-v1', 'reached'],
      ['cp-a0-r4+research-v1', 'reached'],
      ['cp-a0-r4+chapter-feedback-v1', 'refused'],
    ] as const) {
      const { ports, calls } = fakePorts({
        instance: { ...INSTANCE, contract_version: version, capabilities: RESEARCH_CAPABILITIES },
        'intake.put': reachedTheHost(),
      });
      const client = await connect(ports);
      try {
        const result = await client.callTool({ name: 'narralens_intake_put', arguments: RESEARCH_INTAKE });
        expect(result.isError, version).toBe(true);
        if (expected === 'reached') {
          // The request reached the research intake route; the fake Host refused it
          // with a contract error, which is not the gate's refusal.
          expect(envelope(result).code, version).toBe('NOT_FOUND');
          expect(calls, version).toContain('intake.put');
        } else {
          // The chapter-feedback profile does not carry the research profile.
          expect(envelope(result).code, version).toBe('CAPABILITY_UNAVAILABLE');
          expect(calls, version).not.toContain('intake.put');
        }
      } finally {
        await client.close();
      }
    }
  });

  it('still gates the research workflow on the research spelling', async () => {
    for (const [version, expected] of [
      ['cp-a0-r4+research-v1', 'reached'],
      ['cp-a0-r4+chapter-feedback-v1', 'refused'],
    ] as const) {
      const { ports, calls } = fakePorts({
        instance: { ...INSTANCE, contract_version: version, capabilities: RESEARCH_CAPABILITIES },
        'workflow.run.prepare': reachedTheHost(),
      });
      const client = await connect(ports);
      try {
        const result = await client.callTool({ name: 'narralens_workflow_run_prepare', arguments: RESEARCH_RUN });
        expect(result.isError, version).toBe(true);
        if (expected === 'reached') {
          expect(envelope(result).code, version).toBe('NOT_FOUND');
          expect(calls, version).toContain('workflow.run.prepare');
        } else {
          expect(envelope(result).code, version).toBe('CAPABILITY_UNAVAILABLE');
          expect(calls, version).not.toContain('workflow.run.prepare');
        }
      } finally {
        await client.close();
      }
    }
  });
});
