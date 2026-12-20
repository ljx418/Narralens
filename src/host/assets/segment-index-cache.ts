/**
 * C04 · 片段索引的派生缓存。
 *
 * 缓存键覆盖：源摘要、上游固定 SHA、上游工具文件摘要、运行器版本、区间（半开 PTS）与选项。
 * 复用 Host 既有的规范化序列化（src/host/engine/source-digest-v1.ts 的 canonicalJson），
 * 不自建数据库，也不另造一套 canonical 变体；因此键里只允许整数、字符串、布尔与 null。
 *
 * 命中规则：条目存在、键一致、且每个产物仍存在且摘要一致，才算复用。
 * 源变化只会让“引用该源摘要”的键失效，其他源的条目不受影响。
 */

import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { canonicalJson } from "../engine/source-digest-v1.js";
import { hashFileSha256 } from "./segment-index-tools.js";

export const SEGMENT_INDEX_CACHE_SCHEMA = "narralens.segment-index.cache@1";

export type CanonicalValue =
  | string
  | number
  | boolean
  | null
  | readonly CanonicalValue[]
  | { readonly [key: string]: CanonicalValue };

export interface IndexStorage {
  readText(path: string): Promise<string | null>;
  writeTextAtomic(path: string, text: string): Promise<void>;
  hashFile(path: string): Promise<string>;
  fileBytes(path: string): Promise<number | null>;
  ensureDir(path: string): Promise<void>;
}

export function createFileSystemIndexStorage(): IndexStorage {
  return {
    async readText(path: string): Promise<string | null> {
      try {
        return await readFile(path, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async writeTextAtomic(path: string, text: string): Promise<void> {
      await mkdir(dirname(path), { recursive: true });
      const temporary = path + "." + randomUUID() + ".tmp";
      try {
        await writeFile(temporary, text, { encoding: "utf8", flag: "wx" });
        const handle = await open(temporary, "r");
        try {
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporary, path);
      } finally {
        await unlink(temporary).catch(() => undefined);
      }
    },
    hashFile: hashFileSha256,
    async fileBytes(path: string): Promise<number | null> {
      try {
        const facts = await stat(path);
        return facts.isFile() ? facts.size : null;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async ensureDir(path: string): Promise<void> {
      await mkdir(path, { recursive: true });
    },
  };
}

export interface CacheInterval {
  readonly start_pts: number;
  readonly end_pts: number;
  readonly time_base: string;
}

export interface CacheIdentity {
  readonly schema: typeof SEGMENT_INDEX_CACHE_SCHEMA;
  readonly source_sha256: string;
  readonly tool: string;
  readonly tool_file_sha256: string;
  readonly upstream_sha: string;
  readonly runner_version: string;
  /** 本包实调脚本的摘要：脚本一变，旧派生结果一律不复用。 */
  readonly runner_script_sha256: string;
  readonly interval: CacheInterval;
  readonly options: Readonly<Record<string, CanonicalValue>>;
}

export interface CacheArtifact {
  /** 相对索引根的路径。 */
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
}

export interface CacheEntry {
  readonly format: typeof SEGMENT_INDEX_CACHE_SCHEMA;
  readonly key: string;
  readonly identity: CacheIdentity;
  readonly tool_version: string | null;
  readonly result: CanonicalValue;
  readonly artifacts: readonly CacheArtifact[];
}

export function cacheKey(identity: CacheIdentity): string {
  return createHash("sha256").update(canonicalJson(identity)).digest("hex");
}

export interface CacheReadOutcome {
  readonly entry: CacheEntry | null;
  readonly reason: "hit" | "missing" | "invalid";
}

export class SegmentIndexCache {
  constructor(private readonly storage: IndexStorage, private readonly root: string) {}

  entryPath(key: string): string {
    return join(this.root, "cache", key + ".json");
  }

  /** 命中必须同时满足：条目可解析、键一致、产物存在且摘要一致。 */
  async read(identity: CacheIdentity): Promise<CacheReadOutcome> {
    const key = cacheKey(identity);
    const text = await this.storage.readText(this.entryPath(key));
    if (text === null) return { entry: null, reason: "missing" };
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { entry: null, reason: "invalid" };
    }
    const record = parsed as Partial<CacheEntry> | null;
    if (record === null || typeof record !== "object") return { entry: null, reason: "invalid" };
    if (record.format !== SEGMENT_INDEX_CACHE_SCHEMA || record.key !== key) return { entry: null, reason: "invalid" };
    const artifacts = Array.isArray(record.artifacts) ? record.artifacts : null;
    if (artifacts === null) return { entry: null, reason: "invalid" };
    for (const artifact of artifacts) {
      if (artifact === null || typeof artifact !== "object") return { entry: null, reason: "invalid" };
      const absolute = join(this.root, artifact.path);
      const bytes = await this.storage.fileBytes(absolute);
      if (bytes === null || bytes !== artifact.bytes) return { entry: null, reason: "invalid" };
      const digest = await this.storage.hashFile(absolute);
      if (digest !== artifact.sha256) return { entry: null, reason: "invalid" };
    }
    return { entry: record as CacheEntry, reason: "hit" };
  }

  async write(entry: CacheEntry): Promise<void> {
    await this.storage.ensureDir(join(this.root, "cache"));
    await this.storage.writeTextAtomic(this.entryPath(entry.key), canonicalJson(entry) + "\n");
  }
}
