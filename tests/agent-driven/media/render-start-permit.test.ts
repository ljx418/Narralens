/**
 * NL-009 R2: a renderer process may not start its media before the Host has bound it to
 * the exact job, attempt and generation.
 *
 * These cases drive REAL Linux processes: the preloaded gate is the shipped file, the
 * permit is a real pipe, and the "media" is a marker file the body writes when it runs.
 * Nothing here starts a real render, a browser or an encoder.
 *
 * The worker-thread case is not decoration: the pinned renderer starts worker threads,
 * and a preloaded module is evaluated again in every one of them. A gate that answered
 * there would refuse a renderer the Host did permit - that is a real regression this
 * file keeps closed.
 */
import { afterEach, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeRenderer, renderStartPermitPath } from '../../../src/host/render/native-renderer.js';
import { observeCacheProcessIdentity } from '../../../src/adapters/openfilm/cache-process-supervisor.js';

const roots: string[] = [];

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'nl009-start-permit-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** The "media": the body of the gated process. It only ever runs after the permit. */
function writeBody(root: string, withWorkerThread = false): { body: string; marker: string; threadMarker: string } {
  const marker = join(root, 'media-started');
  const threadMarker = join(root, 'thread-started');
  const body = join(root, 'body.mjs');
  writeFileSync(body, [
    'import { writeFileSync } from "node:fs";',
    withWorkerThread
      ? `import { Worker } from "node:worker_threads";
const worker = new Worker('require("node:fs").writeFileSync(${JSON.stringify(threadMarker)}, "thread");', { eval: true });
worker.on("exit", () => { writeFileSync(${JSON.stringify(marker)}, "started"); });`
      : `writeFileSync(${JSON.stringify(marker)}, "started");`,
    '',
  ].join('\n'));
  return { body, marker, threadMarker };
}

function gated(body: string): ReturnType<typeof spawn> {
  return spawn(process.execPath, ['--require', renderStartPermitPath(), body], {
    stdio: ['ignore', 'ignore', 'pipe', 'pipe'],
    detached: true,
  });
}

function exited(child: ReturnType<typeof spawn>): Promise<{ code: number | null; signal: string | null; stderr: string }> {
  return new Promise((resolve) => {
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    child.on('exit', (code, signal) => resolve({ code, signal, stderr }));
  });
}

it('starts the body only after the Host writes the permit', async () => {
  const root = workspace();
  const { body, marker } = writeBody(root);
  const child = gated(body);
  (child.stdio[3] as { end: (text: string) => void }).end('go\n');
  const result = await exited(child);
  expect(result.code).toBe(0);
  expect(existsSync(marker)).toBe(true);
});

it('refuses a renderer whose permit pipe was closed, and the body never runs', async () => {
  const root = workspace();
  const { body, marker } = writeBody(root);
  const child = gated(body);
  (child.stdio[3] as { end: () => void }).end();
  const result = await exited(child);
  expect(result.code).toBe(78);
  expect(existsSync(marker)).toBe(false);
  expect(result.stderr).toContain('was not permitted to start');
});

it('refuses an explicit denial, and the body never runs', async () => {
  const root = workspace();
  const { body, marker } = writeBody(root);
  const child = gated(body);
  (child.stdio[3] as { end: (text: string) => void }).end('deny\n');
  const result = await exited(child);
  expect(result.code).toBe(78);
  expect(existsSync(marker)).toBe(false);
  expect(result.stderr).toContain('deny');
});

it('never gates a worker thread of a permitted renderer', async () => {
  const root = workspace();
  const { body, marker, threadMarker } = writeBody(root, true);
  const child = gated(body);
  (child.stdio[3] as { end: (text: string) => void }).end('go\n');
  const result = await exited(child);
  expect(result.code).toBe(0);
  expect(existsSync(threadMarker)).toBe(true);
  expect(existsSync(marker)).toBe(true);
});

it('exits when the Host that owns the permit dies', async () => {
  const root = workspace();
  const { body, marker } = writeBody(root);
  const hostScript = join(root, 'host.mjs');
  writeFileSync(hostScript, [
    'import { spawn } from "node:child_process";',
    'import { writeSync } from "node:fs";',
    `const child = spawn(process.execPath, ["--require", ${JSON.stringify(renderStartPermitPath())}, ${JSON.stringify(body)}], { stdio: ["ignore", "ignore", "pipe", "pipe"] });`,
    'writeSync(1, String(child.pid));',
    '// The Host dies without ever writing a permit.',
    'process.kill(process.pid, "SIGKILL");',
    '',
  ].join('\n'));
  const host = spawn(process.execPath, [hostScript], { stdio: ['ignore', 'pipe', 'ignore'] });
  let announced = '';
  host.stdout?.on('data', (chunk: Buffer) => { announced += chunk.toString('utf8'); });
  await new Promise<void>((resolve) => host.on('exit', () => resolve()));
  const pid = Number(announced.trim());
  expect(Number.isSafeInteger(pid) && pid > 0).toBe(true);
  const deadline = Date.now() + 20_000;
  for (;;) {
    const observed = observeCacheProcessIdentity(pid);
    if (observed.presence === 'gone') break;
    expect(observed.presence).not.toBe('unknown');
    if (Date.now() >= deadline) throw new Error('the orphaned renderer did not exit');
    await new Promise<void>((done) => { setTimeout(done, 50); });
  }
  expect(existsSync(marker)).toBe(false);
});

/** The production renderer, with a real (and useless) upstream root: the pinned worker
 * is expected to fail, and the only thing these cases read is whether the gate refused. */
function renderer(root: string, on_process: (pid: number) => void | Promise<void>, start_permit_timeout_ms?: number): { render: () => Promise<unknown>; stderr: () => string } {
  const upstream = join(root, 'upstream');
  const staging = join(root, 'staging');
  const project = join(root, 'project');
  for (const directory of [upstream, staging, project]) mkdirSync(directory, { recursive: true, mode: 0o700 });
  const collected: string[] = [];
  const instance = new NativeRenderer({
    upstream_root: upstream,
    on_stderr: (chunk) => { collected.push(chunk); },
    on_process,
    ...(start_permit_timeout_ms === undefined ? {} : { start_permit_timeout_ms }),
  });
  return {
    stderr: () => collected.join(''),
    render: () => instance.render({
      project_root: project,
      native_entry: 'film.html',
      out_path: join(staging, 'out.mp4'),
      staging_root: staging,
      upstream_root: upstream,
      width: 320,
      height: 180,
      fps: 30,
      timeout_ms: 20_000,
      signal: undefined,
    }),
  };
}

it('stops a renderer whose durable binding failed, and the attempt produces nothing', async () => {
  const root = workspace();
  const instance = renderer(root, () => { throw new Error('the binding was refused'); });
  await expect(instance.render()).rejects.toMatchObject({ code: 'RENDER_PROCESS_UNBOUND' });
  // The permit was closed before the group was stopped, so the pinned worker never ran
  // far enough to answer.
  expect(existsSync(join(root, 'staging', 'render-response.json'))).toBe(false);
}, 60_000);

it('refuses a renderer whose binding never answers, instead of leaving it blocked', async () => {
  const root = workspace();
  const instance = renderer(root, () => new Promise<void>(() => undefined), 300);
  await expect(instance.render()).rejects.toMatchObject({ code: 'RENDER_PROCESS_UNBOUND' });
  expect(existsSync(join(root, 'staging', 'render-response.json'))).toBe(false);
}, 60_000);

it('permits a renderer whose durable binding succeeded', async () => {
  const root = workspace();
  const instance = renderer(root, () => undefined);
  // The pinned worker itself fails against a missing upstream root. What is asserted is
  // that it was allowed to run at all: an unbound renderer is the only one refused here.
  const error = await instance.render().then(() => null, (reason: unknown) => reason as { code?: string });
  expect(error?.code).not.toBe('RENDER_PROCESS_UNBOUND');
}, 60_000);

it('ships a gate that is preloaded by the renderer itself', () => {
  const source = readFileSync(renderStartPermitPath(), 'utf8');
  expect(source).toContain('isMainThread');
  expect(source).toContain('REFUSED_EXIT_CODE');
});
