import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PrivateReadError,
  readPrivateFile,
  readPrivateText,
} from '../../../src/host/media/project-cover-private-read.js';

/**
 * THE PRIVATE READ (NL-010 封面候选读侧 · A 的私有读工具).
 *
 * The independent review found two halves of one gap:
 *
 *   - **the chain was not proved**. The old read checked the last component and the
 *     path string; `O_NOFOLLOW` only covers the one entry that was opened, so a linked
 *     or replaced ancestor could carry the read out of the private root;
 *   - **the read was not bounded**. The old read was `readFile`: it read to EOF with no
 *     hard bound, and it did so **after** the size had been observed, so a file that
 *     grew in between was read past the size that was observed.
 *
 * These cases are about that tool alone. They touch no database, no Host and no media:
 * a temporary directory, real files, and the refusal reasons the tool reports.
 *
 * The refusals are proved to be **reachable** by each of their own conditions: a link
 * in the chain, a link at the leaf, a bound that is exceeded, a size that does not
 * match the recorded one, and bytes that are there beyond the size that was observed.
 */

const CONTENT = Buffer.from('the private bytes of one cover candidate\n', 'utf8');

/** The reason a private read was refused, or the failure of a refusal that did not happen. */
async function reasonOf(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
  } catch (error) {
    if (error instanceof PrivateReadError) return error.reason;
    throw error;
  }
  throw new Error('The refusal did not happen.');
}

/** A private root with one project directory, one set directory and one file. */
async function privateRoot(): Promise<{
  readonly root: string;
  readonly outside: string;
  readonly relative: string;
  readonly cleanup: () => Promise<void>;
}> {
  const root = await mkdtemp(join(tmpdir(), 'cover-private-read-'));
  const outside = await mkdtemp(join(tmpdir(), 'cover-private-outside-'));
  await mkdir(join(root, 'project-1', 'set-1'), { recursive: true, mode: 0o700 });
  await writeFile(join(root, 'project-1', 'set-1', 'cover.png'), CONTENT, { mode: 0o600 });
  await writeFile(join(outside, 'secret.png'), CONTENT, { mode: 0o600 });
  return {
    root,
    outside,
    relative: 'project-1/set-1/cover.png',
    cleanup: async () => {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    },
  };
}

describe('the private read: anchored, bounded, and proved at every level', () => {
  it('reads the bytes of the file and proves them with their own digest', async () => {
    const fixture = await privateRoot();
    try {
      const read = await readPrivateFile({
        private_root: fixture.root,
        relative_path: fixture.relative,
        max_bytes: 1024 * 1024,
      });
      expect(read.bytes.equals(CONTENT)).toBe(true);
      expect(read.size).toBe(CONTENT.length);
      expect(read.sha256).toBe(createHash('sha256').update(CONTENT).digest('hex'));
      // The very same read as text, under the very same bound.
      const text = await readPrivateText({
        private_root: fixture.root, relative_path: fixture.relative, max_bytes: 1024 * 1024,
      });
      expect(text).toBe(CONTENT.toString('utf8'));
    } finally {
      await fixture.cleanup();
    }
  });

  it('refuses a path that walks out of the private root', async () => {
    const fixture = await privateRoot();
    try {
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: '../escape.png', max_bytes: 1024,
      }))).toBe('PATH_REJECTED');
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: '/etc/passwd', max_bytes: 1024,
      }))).toBe('PATH_REJECTED');
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: 'project-1/../../escape.png', max_bytes: 1024,
      }))).toBe('PATH_REJECTED');
      // A root that is not a directory is refused as well.
      expect(await reasonOf(() => readPrivateFile({
        private_root: join(fixture.root, 'project-1', 'set-1', 'cover.png'),
        relative_path: 'cover.png', max_bytes: 1024,
      }))).toBe('ROOT_UNAVAILABLE');
    } finally {
      await fixture.cleanup();
    }
  });

  it('refuses an ancestor of the chain that is a link or was replaced', async () => {
    const fixture = await privateRoot();
    try {
      // The PROJECT directory is a link out of the private root: the read must not
      // follow it, not even though the file under it is a perfectly ordinary file.
      await rm(join(fixture.root, 'project-1'), { recursive: true, force: true });
      await symlink(fixture.outside, join(fixture.root, 'project-1'));
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: 'project-1/secret.png', max_bytes: 1024,
      }))).toBe('DIRECTORY_REPLACED');
      // The SET directory is a link out of the private root.
      await rm(join(fixture.root, 'project-1'), { recursive: true, force: true });
      await mkdir(join(fixture.root, 'project-1'), { mode: 0o700 });
      await symlink(fixture.outside, join(fixture.root, 'project-1', 'set-1'));
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: 'project-1/set-1/secret.png', max_bytes: 1024,
      }))).toBe('DIRECTORY_REPLACED');
    } finally {
      await fixture.cleanup();
    }
  });

  it('refuses the leaf itself when it is a link', async () => {
    const fixture = await privateRoot();
    try {
      const leaf = join(fixture.root, 'project-1', 'set-1', 'cover.png');
      await rm(leaf, { force: true });
      await symlink(join(fixture.outside, 'secret.png'), leaf);
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: fixture.relative, max_bytes: 1024,
      }))).toBe('NOT_A_FILE');
    } finally {
      await fixture.cleanup();
    }
  });

  it('refuses a file that is beyond the bound of the read', async () => {
    const fixture = await privateRoot();
    try {
      // The bound is a hard bound: the file is refused BEFORE it is read.
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: fixture.relative, max_bytes: CONTENT.length - 1,
      }))).toBe('TOO_LARGE');
      // And a bound that is not usable is refused as well.
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: fixture.relative, max_bytes: -1,
      }))).toBe('TOO_LARGE');
      // The same bound the manifest is read under is the one that is used here.
      const read = await readPrivateFile({
        private_root: fixture.root, relative_path: fixture.relative, max_bytes: CONTENT.length,
      });
      expect(read.size).toBe(CONTENT.length);
    } finally {
      await fixture.cleanup();
    }
  });

  it('refuses a file that grew past the size that was recorded', async () => {
    const fixture = await privateRoot();
    try {
      // The file on disk is larger than the bytes that were recorded for it: the read
      // refuses it instead of reading the extra bytes.
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: fixture.relative,
        max_bytes: 1024 * 1024, expected_bytes: CONTENT.length - 1,
      }))).toBe('SIZE_MISMATCH');
      // And the other way round: a file that is smaller than the recorded size.
      expect(await reasonOf(() => readPrivateFile({
        private_root: fixture.root, relative_path: fixture.relative,
        max_bytes: 1024 * 1024, expected_bytes: CONTENT.length + 1,
      }))).toBe('SIZE_MISMATCH');
    } finally {
      await fixture.cleanup();
    }
  });

  it('refuses bytes that are there beyond the size it observed', async () => {
    // A file whose size is reported as zero and which nevertheless has bytes: the read
    // must not serve a byte that was not observed. This is the very check that a file
    // which grew while it was read trips, and it is reachable without a race.
    //
    // The root is the RESOLVED process directory (`/proc/<pid>`), because `/proc/self`
    // is itself a symbolic link and a root that is a link is refused — that refusal is
    // proved by the very next line.
    const read = await readPrivateFile({
      private_root: `/proc/${process.pid}`, relative_path: 'status', max_bytes: 1024 * 1024,
    }).then(() => 'NO_REFUSAL', (error: unknown) => {
      if (error instanceof PrivateReadError) return error.reason;
      throw error;
    });
    expect(read).toBe('FILE_GREW');
    // `/proc/self` is a link to a directory: a root that is a link is refused, and
    // nothing behind it is served.
    expect(await reasonOf(() => readPrivateFile({
      private_root: '/proc/self', relative_path: 'status', max_bytes: 1024 * 1024,
    }))).toBe('ROOT_UNAVAILABLE');
  });

  it('refuses bytes that appear while the file is read', async () => {
    const fixture = await privateRoot();
    try {
      // A file big enough that the read itself takes a moment, and one byte appended
      // while it is in flight. The read may observe the growth as a larger file (which
      // the size bound then refuses) or as bytes beyond the size it observed (which the
      // tail check refuses): it may never serve more bytes than the bound allows.
      const big = Buffer.alloc(8 * 1024 * 1024, 0x41);
      await writeFile(join(fixture.root, 'project-1', 'set-1', 'big.bin'), big, { mode: 0o600 });
      const reasons: string[] = [];
      for (const delay of [1, 2, 3, 4, 6]) {
        const pending = readPrivateFile({
          private_root: fixture.root, relative_path: 'project-1/set-1/big.bin',
          max_bytes: big.length,
        });
        const timer = setTimeout(() => {
          void import('node:fs/promises').then(({ appendFile }) =>
            appendFile(join(fixture.root, 'project-1', 'set-1', 'big.bin'), Buffer.from([0x42])));
        }, delay);
        const outcome = await pending.then(
          (value) => ({ grew: false, size: value.size }),
          (error: unknown) => ({ grew: true, size: error instanceof PrivateReadError ? error.reason : 'UNKNOWN' }),
        );
        clearTimeout(timer);
        if (outcome.grew) reasons.push(String(outcome.size));
        // The bound is never exceeded, whatever happened.
        expect(Number(outcome.size) <= big.length || outcome.grew).toBe(true);
      }
      // At least one of the attempts observed the growth and refused it. How the growth
      // is observed depends on when it lands: the bound refuses it (TOO_LARGE), the
      // recorded size refuses it (SIZE_MISMATCH), or the tail check refuses it
      // (FILE_GREW). Every one of them is a refusal, and none of them serves a byte.
      expect(reasons.length).toBeGreaterThan(0);
      expect(reasons.every((reason) =>
        reason === 'FILE_GREW' || reason === 'SIZE_MISMATCH' || reason === 'TOO_LARGE')).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  }, 60000);
});
