/**
 * C04 · 片段索引的写入锁。
 *
 * 默认沿用 Host 既有租约：src/host/render/native-render-checkpoints.mjs 的 acquireCheckpointLease。
 * 该租约要求输出根是私有目录（0700、属主一致、非符号链接），在 Windows 挂载目录（如 /mnt/c）上
 * 会被 CHECKPOINT_DIRECTORY_UNVERIFIED 拒绝——这是 Host 的既定安全语义，本包不改它。
 *
 * 因此提供一个必须显式选用的后备：与 Host 相同的 flock(1) + fd 9 语义，
 * 只是不做私有目录校验。使用它时，索引会登记 INDEX_LOCK_KIND 与 HOST_LEASE_UNAVAILABLE 缺口，
 * 不做静默降级。未显式选用且 Host 租约不可用时，构建直接拒绝，不写任何文件。
 */

import { spawnSync } from "node:child_process";
import { closeSync, constants, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";

import { acquireCheckpointLease } from "../render/native-render-checkpoints.mjs";

export type IndexLockKind = "host-lease" | "flock-fallback";

export interface IndexLock {
  readonly kind: IndexLockKind;
  readonly detail: string;
  release(): void;
}

export type IndexLockProvider = (indexRoot: string) => IndexLock;

export class IndexLockError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "IndexLockError";
  }
}

export function createHostLeaseLockProvider(): IndexLockProvider {
  return (indexRoot: string): IndexLock => {
    let lease: { close(): void };
    try {
      lease = acquireCheckpointLease(indexRoot);
    } catch (error) {
      throw new IndexLockError(
        "HOST_LEASE_UNAVAILABLE",
        error instanceof Error ? error.message : String(error),
      );
    }
    return {
      kind: "host-lease",
      detail: "src/host/render/native-render-checkpoints.mjs acquireCheckpointLease",
      release: () => lease.close(),
    };
  };
}

/** 与 src/host/agent-driven/owned-runtime.ts 相同的 flock(1) fd 9 用法与冲突退出码。 */
export function createFlockFallbackLockProvider(): IndexLockProvider {
  return (indexRoot: string): IndexLock => {
    mkdirSync(indexRoot, { recursive: true });
    const path = join(indexRoot, ".index.lock");
    const fd = openSync(path, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
    const stdio: (number | "ignore")[] = Array.from({ length: 10 }, () => "ignore");
    stdio[9] = fd;
    const result = spawnSync("flock", ["--exclusive", "--nonblock", "--conflict-exit-code", "73", "9"], { stdio });
    if (result.error) {
      closeSync(fd);
      throw new IndexLockError("INDEX_LOCK_TOOL_UNAVAILABLE", result.error.message);
    }
    if (result.status === 73) {
      closeSync(fd);
      throw new IndexLockError("INDEX_LOCK_HELD", "另一个进程正在写同一索引根");
    }
    if (result.status !== 0) {
      closeSync(fd);
      throw new IndexLockError("INDEX_LOCK_UNVERIFIED", "flock 退出码 " + String(result.status));
    }
    return {
      kind: "flock-fallback",
      detail: "flock(1) --exclusive --nonblock fd 9（Host 租约在 Windows 挂载目录不可用时的显式后备）",
      release: () => closeSync(fd),
    };
  };
}
