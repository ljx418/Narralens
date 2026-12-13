import { createHash } from 'node:crypto';
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

import { assertSafeRelativePath } from '../render/snapshot-copy.js';

/**
 * THE PRIVATE READ (NL-010 封面候选读侧 · 子票 A 的私有读工具).
 *
 * 这一层只做一件事：**从私有读根里，按上限把一个文件真读出来**。
 *
 * 复核指出的缺口有两半，这一层是它们的落点：
 *
 * - **全链约束**。原来的读取只检查了「集合目录的末级」和「路径字符串」：
 *   `O_NOFOLLOW` 只覆盖**被打开的那一个**末级，根、工程目录和任何祖先都没有被证明
 *   还在私有目录里，一个指向别处的符号链接祖先可以把它带出根外。
 *   这里从**根的描述符**出发逐级打开：每一级都用 `O_NOFOLLOW` 打开（所以它不是符号
 *   链接），并且打开出来的描述符要和**那个名字在父目录里的条目**是同一个
 *   （`dev`/`ino` 相同）—— 目录被换掉、目录是个链接，都在这一步暴露。
 *   末级的文件同样要证明「它就是那个名字在父目录里的普通文件」。
 * - **有界读取**。原来的读取是 `readFile`：没有上限地整读到 EOF，而且是在
 *   `fstat` **之后**才读，所以文件在这中间长大就能读过预先观测到的尺寸。
 *   这里按上限读：**先看尺寸，超限即拒**；读满观测到的长度之后还要**读一次尾巴**，
 *   多出来一个字节就是「读的时候长了」，拒；读完之后再看一次身份，变了也拒。
 * - **根自己不能是链接**。原来根是用路径打开的（`O_NOFOLLOW` 只管末级），而
 *   `statSync(root)` 会**跟随**根的链接：配置里的私有根若是一个指向别处的别名，
 *   打开的与比对的其实是同一个目标，读回的是**别处**的字节。现在根从它的**受信
 *   父目录**里按名字打开（`O_NOFOLLOW`），并与父目录里那个**条目**比 `dev`/`ino`：
 *   根是链接就被拒，根被换掉也被拒。
 *
 * 用的都是这台机器上**已有的**安全路径与句柄工具：
 * - `assertSafeRelativePath`（`host/render/snapshot-copy.ts`）判相对路径；
 * - `/proc/self/fd/<fd>/<name>` 的**描述符锚定**打开，是
 *   `host/agent-driven/local-asset-registry.ts`、`host/agent-driven/retained-source-tree.ts`
 *   和 `host/render/committed-render-phases.ts` 已经在用的那一种：父目录的描述符
 *   被握住，子项从它里面打开，所以父目录被改名也改不了指向。
 *
 * **受信的范围，说清楚**：
 * - **受信的是「配置所命名的私有根的父目录」**。私有根本身来自 Host 自己的配置
 *   （`CoverRoots.read_root`，默认是 `<created_root>-cover-candidates`），它的**父目录**
 *   是 Host 的状态目录，按路径打开即可；**私有根自己的那个名字必须是一个真的目录
 *   条目**（不是符号链接），这一层自己证明。
 * - **运行支持范围**：这一层（以及 Host 里同一族的锚定读：`local-asset-registry.ts`、
 *   `retained-source-tree.ts`、`prepared-draft-verifier.ts`、`committed-render-phases.ts`）
 *   依赖 POSIX 的 `/proc/self/fd`。**WSL2/Linux 上成立；原生 Windows 上没有这个锚**，
 *   此时的读是**被拒**（`PLATFORM_UNSUPPORTED`），**没有**退化成按路径直读——
 *   退化就是不安全的后门。原生 Windows 要能用，得另有一个锚定办法，那是**另一张票**。
 *
 * 这一层**不判断**任何业务事实：它不知道什么是封面候选集，也不知道摘要该是多少。
 * 它只回答「这个私有根里的这个相对路径，能不能按上限读成一个不会变的普通文件的字节」。
 * 摘要、大小、格式、集合身份都由调用方自己再核一遍。
 */

/** Why a private read was refused. The caller maps it onto its own vocabulary. */
export type PrivateReadReason =
  /** The relative path is not a plain relative path. */
  | 'PATH_REJECTED'
  /** The private root is not a directory, or not the one it was named. */
  | 'ROOT_UNAVAILABLE'
  /** A component of the path is not a directory, was replaced, or is a link. */
  | 'DIRECTORY_REPLACED'
  /** The entry is not the regular file it was named. */
  | 'NOT_A_FILE'
  /** The entry is beyond the bound of this read. */
  | 'TOO_LARGE'
  /** The entry is not of the size that was recorded. */
  | 'SIZE_MISMATCH'
  /** The entry changed while it was read. */
  | 'FILE_GREW'
  /** This runtime cannot anchor a read inside a directory it holds open. */
  | 'PLATFORM_UNSUPPORTED';

/** The refusal of a private read. It carries a reason, never a path. */
export class PrivateReadError extends Error {
  constructor(readonly reason: PrivateReadReason, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'PrivateReadError';
  }
}

/** The bytes of one private file, read under a bound. */
export interface PrivateFileBytes {
  /** The bytes that were read, from the one handle that was proved. */
  readonly bytes: Buffer;
  /** The digest of those bytes. */
  readonly sha256: string;
  /** How many bytes there are. */
  readonly size: number;
}

/** The anchored name of an entry inside a directory we hold open. */
const at = (fd: number, name: string): string => `/proc/self/fd/${fd}/${name}`;

/**
 * Open the private root and prove it is the directory it was named.
 *
 * The root is the **trust anchor of the read**: it comes from the Host's own
 * configuration and not from a request. The contract that is proved here is:
 *
 *   - the **parent** of the configured root is the trusted directory. It is opened by
 *     path (it is configuration, and it is the Host's own state directory), and the
 *     descriptor is checked against the directory the path names;
 *   - the **configured name itself** has to be a real directory entry. It is opened
 *     **from the trusted parent** with `O_NOFOLLOW`, so a root that is a symbolic
 *     link is refused instead of being followed to whatever it points at;
 *   - the descriptor has to be that very entry (`dev`/`ino` against the **entry** in
 *     the parent), and the configured path still has to resolve to the same inode.
 *
 * A root that is renamed after it was opened keeps the bytes of the object that is
 * held: the descriptor is the object, not the name.
 */
function openRoot(root: string): number {
  const name = basename(root);
  const parent = dirname(root);
  if (name.length === 0 || parent.length === 0) {
    throw new PrivateReadError('ROOT_UNAVAILABLE', 'The private root is not named as a directory.');
  }
  if (!existsSync('/proc/self/fd')) {
    // This runtime cannot anchor a name inside a directory it holds open. There is no
    // safe fallback: the read is refused instead of being done by path.
    throw new PrivateReadError('PLATFORM_UNSUPPORTED', 'This runtime cannot anchor a private read.');
  }
  let parentFd: number;
  try {
    parentFd = openSync(parent, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NONBLOCK);
  } catch (error) {
    throw new PrivateReadError('ROOT_UNAVAILABLE', 'The private root has no parent directory.', { cause: error });
  }
  let fd: number | undefined;
  try {
    // The trusted parent is opened by path, so it is checked against the directory
    // that path names: a parent that was replaced between the open and the check is
    // not the parent that was trusted.
    try {
      const heldParent = fstatSync(parentFd, { bigint: true });
      const namedParent = statSync(parent, { bigint: true });
      if (!heldParent.isDirectory() || !namedParent.isDirectory()
        || heldParent.dev !== namedParent.dev || heldParent.ino !== namedParent.ino) {
        throw new PrivateReadError('ROOT_UNAVAILABLE', 'The private root has no parent directory.');
      }
    } catch (error) {
      if (error instanceof PrivateReadError) throw error;
      throw new PrivateReadError('ROOT_UNAVAILABLE', 'The private root has no parent directory.', { cause: error });
    }
    // The configured name, opened FROM the trusted parent. `O_NOFOLLOW` refuses a
    // link: the root has to be a directory in its own right. A name that is not there
    // at all fails the same way, and neither failure is allowed to carry a path out
    // of this layer: both are "the private root is not the directory it was named".
    try {
      fd = openSync(at(parentFd, name), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch (error) {
      throw new PrivateReadError('ROOT_UNAVAILABLE', 'The private root is not the directory it was named.', { cause: error });
    }
    // The identity of the entry, and the identity of the configured path. An entry
    // that vanishes between the open and the check is the same refusal as one that
    // was never there — and a raw filesystem error would carry a path out of this
    // layer, so it is turned into a reason here.
    try {
      const held = fstatSync(fd, { bigint: true });
      const named = lstatSync(at(parentFd, name), { bigint: true });
      if (!held.isDirectory() || !named.isDirectory() || named.isSymbolicLink()
        || held.dev !== named.dev || held.ino !== named.ino) {
        throw new PrivateReadError('ROOT_UNAVAILABLE', 'The private root is not the directory it was named.');
      }
      // And the configured path still points at the very entry that is held.
      const resolved = statSync(root, { bigint: true });
      if (!resolved.isDirectory() || resolved.dev !== held.dev || resolved.ino !== held.ino) {
        throw new PrivateReadError('ROOT_UNAVAILABLE', 'The private root is not the directory it was named.');
      }
    } catch (error) {
      if (error instanceof PrivateReadError) throw error;
      throw new PrivateReadError('ROOT_UNAVAILABLE', 'The private root is not the directory it was named.', { cause: error });
    }
    return fd;
  } catch (error) {
    if (fd !== undefined) closeSync(fd);
    throw error;
  } finally {
    closeSync(parentFd);
  }
}

/**
 * Open one directory below the one we hold, and prove it is that directory.
 *
 * `O_NOFOLLOW` refuses a link; the identity comparison refuses a directory that was
 * replaced between the open and the check. The parent descriptor is held, so a rename
 * of the parent cannot redirect the walk.
 */
function openDirectory(parent: number, name: string): number {
  let fd: number;
  try {
    fd = openSync(at(parent, name), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    throw new PrivateReadError('DIRECTORY_REPLACED', 'A component of the private path is not a directory.', { cause: error });
  }
  try {
    const held = fstatSync(fd, { bigint: true });
    const named = lstatSync(at(parent, name), { bigint: true });
    if (!held.isDirectory() || !named.isDirectory() || named.isSymbolicLink()
      || held.dev !== named.dev || held.ino !== named.ino) {
      throw new PrivateReadError('DIRECTORY_REPLACED', 'A component of the private path was replaced.');
    }
    return fd;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

/**
 * Read one file out of the directory we hold, under a bound.
 *
 * The file is opened with `O_NOFOLLOW` **from the held directory**, it has to be the
 * regular file the name points at, and its bytes are read from **that one handle**:
 * at most the observed size, with the tail checked so a file that grew while it was
 * read is refused instead of served.
 */
async function readAnchoredFile(
  parent: number,
  name: string,
  input: { readonly max_bytes: number; readonly expected_bytes?: number },
): Promise<PrivateFileBytes> {
  let file: Awaited<ReturnType<typeof open>>;
  try {
    file = await open(at(parent, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    throw new PrivateReadError('NOT_A_FILE', 'The private entry is not a regular file.', { cause: error });
  }
  try {
    const held = fstatSync(file.fd, { bigint: true });
    const named = lstatSync(at(parent, name), { bigint: true });
    if (!held.isFile() || !named.isFile() || named.isSymbolicLink()
      || held.dev !== named.dev || held.ino !== named.ino) {
      throw new PrivateReadError('NOT_A_FILE', 'The private entry is not the file it was named.');
    }
    const size = Number(held.size);
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new PrivateReadError('NOT_A_FILE', 'The private entry has a size that cannot be used.');
    }
    if (size > input.max_bytes) {
      throw new PrivateReadError('TOO_LARGE', 'The private entry is beyond the bound of this read.');
    }
    if (input.expected_bytes !== undefined && size !== input.expected_bytes) {
      throw new PrivateReadError('SIZE_MISMATCH', 'The private entry is not of the size that was recorded.');
    }
    const bytes = Buffer.allocUnsafe(size);
    let offset = 0;
    while (offset < size) {
      const read = await file.read(bytes, offset, size - offset, offset);
      if (read.bytesRead <= 0) {
        throw new PrivateReadError('FILE_GREW', 'The private entry changed while it was read.');
      }
      offset += read.bytesRead;
    }
    // The tail: one more byte must not be there. A file that grew while it was read is
    // refused — the bytes that were read are not the bytes that were observed.
    const tail = Buffer.allocUnsafe(1);
    if ((await file.read(tail, 0, 1, size)).bytesRead > 0) {
      throw new PrivateReadError('FILE_GREW', 'The private entry grew while it was read.');
    }
    const after = fstatSync(file.fd, { bigint: true });
    if (after.size !== held.size || after.dev !== held.dev || after.ino !== held.ino) {
      throw new PrivateReadError('FILE_GREW', 'The private entry changed while it was read.');
    }
    return { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), size };
  } finally {
    await file.close();
  }
}

/**
 * Read one file of the private root, under a bound.
 *
 * The path is relative to the root and has to be a plain relative path. The chain from
 * the root down to the file is opened component by component, every one of them with
 * `O_NOFOLLOW` and with an identity check, and the bytes are read from the one handle
 * that was proved — never to EOF, never beyond the bound.
 */
export async function readPrivateFile(input: {
  readonly private_root: string;
  readonly relative_path: string;
  readonly max_bytes: number;
  readonly expected_bytes?: number;
}): Promise<PrivateFileBytes> {
  if (typeof input.private_root !== 'string' || input.private_root.trim().length === 0) {
    throw new PrivateReadError('ROOT_UNAVAILABLE', 'The private root is not named.');
  }
  if (!Number.isSafeInteger(input.max_bytes) || input.max_bytes < 0) {
    throw new PrivateReadError('TOO_LARGE', 'The bound of this read is not usable.');
  }
  let relative: string;
  try {
    relative = assertSafeRelativePath(input.relative_path);
  } catch (error) {
    throw new PrivateReadError('PATH_REJECTED', 'The private path is not a plain relative path.', { cause: error });
  }
  const parts = relative.split('/');
  const rootFd = openRoot(resolve(input.private_root));
  const directories: number[] = [];
  try {
    let parent = rootFd;
    for (const part of parts.slice(0, -1)) {
      const child = openDirectory(parent, part);
      directories.push(child);
      parent = child;
    }
    return await readAnchoredFile(parent, parts[parts.length - 1]!, {
      max_bytes: input.max_bytes,
      ...(input.expected_bytes === undefined ? {} : { expected_bytes: input.expected_bytes }),
    });
  } finally {
    for (const fd of directories) closeSync(fd);
    closeSync(rootFd);
  }
}

/**
 * Read one file of the private root as text, under the very same bound.
 *
 * The bound is in **bytes**, not in characters: a document that is small in characters
 * but large in bytes is refused by the same rule.
 */
export async function readPrivateText(input: {
  readonly private_root: string;
  readonly relative_path: string;
  readonly max_bytes: number;
}): Promise<string> {
  const read = await readPrivateFile(input);
  return read.bytes.toString('utf8');
}
