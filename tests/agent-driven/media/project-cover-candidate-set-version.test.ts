import { describe, expect, it } from 'vitest';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { publishCoverCandidateSetVersion } from '../../../src/host/media/project-cover-package-publication.js';
import type {
  ArtifactVersionRecord,
  CoverCandidateSetDocument,
} from '../../../src/host/creative/product-repository.js';

/**
 * NL-010 封面：候选集自己的不可变版本，**事务级**的两条事实。
 *
 * 候选集的行身份是 (project, artifact_id, version)，而 artifact_id 是**内容派生**的
 * （候选集自己的字节）；行里带的 `input_digest` 是**生产者自己的谱系**，不可变。
 *
 * 1. **精确回放**：同一个 key、同一个正文、同一个谱系 ⇒ 回放，零写入。
 * 2. **谱系冲突**：同一个 key、同一个正文、**另一个谱系** ⇒ 真实的来源冲突，
 *    以 `REVISION_CONFLICT` 拒绝，**在任何写入之前**，整笔事务回滚：
 *    候选集行不变，评审包不存在。
 *
 * 这一层用**真的 SQLite**（内存库、真的表、真的事务）与**真的发布函数**：
 * 没有替身，也没有替身化的存储。
 */

const PROJECT = 'project-1';
const ARTIFACT = 'cover-set-1';
const VERSION = 1;
const AT = '2026-12-10T00:00:00.000Z';
const LATER = '2026-12-10T00:05:00.000Z';
/** THE FIRST PRODUCER'S LINEAGE: the input digest of the run that compiled the set. */
const LINEAGE_FIRST = 'a'.repeat(64);
/** ANOTHER PRODUCER'S LINEAGE: the same bytes, compiled under another run input. */
const LINEAGE_OTHER = 'b'.repeat(64);

const BODY: CoverCandidateSetDocument = {
  format: 'narralens.cover-candidates@1',
  project_id: PROJECT,
  asset_id: 'asset-cover-source',
  source_sha256: 'c'.repeat(64),
  set_id: ARTIFACT,
  covers: [
    {
      cover_id: 'cover-1', frame_index: 3, media_type: 'image/png',
      relative_path: `${ARTIFACT}/cover-0.png`, sha256: 'd'.repeat(64),
      bytes: 128, width: 8, height: 8, source: null, license: null, rights_ref: 'rights-1',
    },
  ],
};

function fixture() {
  const revisions = new RevisionStore();
  const repository = new ProductSqliteRepository(revisions);
  revisions.compose((db) => {
    db.prepare('INSERT OR IGNORE INTO project_state(project_id,revision,updated_at) VALUES(?,1,?)')
      .run(PROJECT, AT);
  });
  return {
    repository,
    /** The durable rows this file watches. */
    rows: (): { sets: ArtifactVersionRecord[]; packages: number; outbox: number } =>
      revisions.compose((db) => ({
        sets: db.prepare('SELECT project_id,artifact_id,version,kind,schema_version,input_digest,'
          + 'content_digest,content_json,input_refs_json,created_at FROM cp_a0_artifact_version '
          + 'ORDER BY artifact_id').all().map((row) => {
            const record = row as unknown as Record<string, unknown>;
            return {
              ...record,
              content_json: JSON.parse(String(record['content_json'])) as unknown,
              input_refs_json: JSON.parse(String(record['input_refs_json'])) as unknown,
            } as unknown as ArtifactVersionRecord;
          }),
        packages: Number(db.prepare('SELECT COUNT(*) AS n FROM cp_a0_review_request').get()?.n ?? 0),
        outbox: Number(db.prepare('SELECT COUNT(*) AS n FROM outbox').get()?.n ?? 0),
      })),
    close: () => revisions.close(),
  };
}

/** Publish one candidate set version, in the caller's own transaction. */
function publish(repository: ProductSqliteRepository, input_digest: string, created_at = AT) {
  return repository.transaction((tx) => publishCoverCandidateSetVersion(tx, {
    project_id: PROJECT,
    artifact_id: ARTIFACT,
    version: VERSION,
    content_json: BODY,
    content_digest: canonicalDigest(BODY),
    input_digest,
    created_at,
  }));
}

describe('NL-010 封面候选集自己的不可变版本', () => {
  it('publishes the row once and reads it back with its own body and lineage', async () => {
    const h = fixture();
    try {
      const written = await publish(h.repository, LINEAGE_FIRST);
      expect(written.kind).toBe('cover');
      expect(written.input_digest).toBe(LINEAGE_FIRST);
      expect(written.content_digest).toBe(canonicalDigest(BODY));
      expect(canonicalDigest(written.content_json)).toBe(canonicalDigest(BODY));
      const stored = h.rows().sets;
      expect(stored).toHaveLength(1);
      expect(stored[0]!.input_digest).toBe(LINEAGE_FIRST);
      expect(stored[0]!.created_at).toBe(AT);
    } finally {
      h.close();
    }
  });

  it('the exact replay of the same lineage is the stored row, and writes nothing', async () => {
    const h = fixture();
    try {
      await publish(h.repository, LINEAGE_FIRST);
      const before = h.rows();
      // THE SAME KEY, THE SAME BODY, THE SAME LINEAGE: this is the replay. The row is
      // immutable, so the second publish reads it back instead of writing it again.
      const replayed = await publish(h.repository, LINEAGE_FIRST, LATER);
      expect(replayed.created_at).toBe(AT);
      expect(replayed.input_digest).toBe(LINEAGE_FIRST);
      // NOTHING WAS WRITTEN: the stored row still carries the FIRST publisher's
      // timestamp, and the row count did not move.
      expect(h.rows()).toEqual(before);
    } finally {
      h.close();
    }
  });

  it('the same set under another producer lineage is refused with REVISION_CONFLICT, before any write', async () => {
    const h = fixture();
    try {
      await publish(h.repository, LINEAGE_FIRST);
      const before = h.rows();

      // THE SAME BYTES, ANOTHER PRODUCER'S LINEAGE. The set's identity is its content,
      // so the key is the same; the lineage is immutable, so this is a real provenance
      // conflict and NOT a replay. The refusal happens BEFORE the write, and it is a
      // TYPED refusal.
      await expect(publish(h.repository, LINEAGE_OTHER)).rejects.toMatchObject({
        code: 'REVISION_CONFLICT',
        message: 'The cover candidate set version was published under another producer lineage.',
      });

      // ZERO WRITES: the row is the first publisher's, and no package was published.
      expect(h.rows()).toEqual(before);
      expect(h.rows().sets[0]!.input_digest).toBe(LINEAGE_FIRST);
      expect(h.rows().packages).toBe(0);
    } finally {
      h.close();
    }
  });

  it('the refusal rolls the whole transaction back: a row written beside it does not survive', async () => {
    const h = fixture();
    try {
      await publish(h.repository, LINEAGE_FIRST);
      // A BENIGN ROW in the SAME transaction as the conflicting publish. The refusal
      // must take the whole transaction down with it: the benign row is not left behind.
      const benign: ArtifactVersionRecord = {
        project_id: PROJECT, artifact_id: 'another-set', version: 1, kind: 'cover',
        schema_version: 1, input_digest: LINEAGE_FIRST, content_digest: canonicalDigest(BODY),
        content_json: BODY, input_refs_json: [], created_at: AT,
      };
      await expect(h.repository.transaction((tx) => {
        tx.put('artifact_version', { project_id: PROJECT, artifact_id: 'another-set', version: 1 }, benign);
        publishCoverCandidateSetVersion(tx, {
          project_id: PROJECT, artifact_id: ARTIFACT, version: VERSION,
          content_json: BODY, content_digest: canonicalDigest(BODY),
          input_digest: LINEAGE_OTHER, created_at: AT,
        });
      })).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });

      const rows = h.rows();
      // ONLY the first publisher's row is there: the benign one went back with the
      // transaction, and the conflict wrote nothing.
      expect(rows.sets.map((row) => row.artifact_id)).toEqual([ARTIFACT]);
      expect(rows.sets[0]!.input_digest).toBe(LINEAGE_FIRST);
      expect(rows.packages).toBe(0);
      expect(rows.outbox).toBe(0);
    } finally {
      h.close();
    }
  });

  it('another body under the same version is refused with REVISION_CONFLICT as well', async () => {
    const h = fixture();
    try {
      await publish(h.repository, LINEAGE_FIRST);
      const before = h.rows();
      const other: CoverCandidateSetDocument = { ...BODY, source_sha256: 'e'.repeat(64) };
      await expect(h.repository.transaction((tx) => publishCoverCandidateSetVersion(tx, {
        project_id: PROJECT, artifact_id: ARTIFACT, version: VERSION,
        content_json: other, content_digest: canonicalDigest(other),
        input_digest: LINEAGE_FIRST, created_at: AT,
      }))).rejects.toMatchObject({
        code: 'REVISION_CONFLICT',
        message: 'The cover candidate set version already carries another body.',
      });
      expect(h.rows()).toEqual(before);
    } finally {
      h.close();
    }
  });
});
