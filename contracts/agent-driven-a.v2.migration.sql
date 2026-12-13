-- NL-010 · personal-research-film v2 · additive descendant migration source.
--
-- This file is the versioned SQL half of the v2 migration's source identity. The
-- receipt's `migration_sha256` names the *identity* of the complete control
-- implementation plus these exact SQL bytes, not these bytes alone; the identity is
-- published in `contracts/agent-driven-a.v2.source-manifest.json`. The digest therefore
-- names the migration that actually writes the v2 rows, instead of the base
-- `agent-driven-a.migration.sql`, whose bytes do not change when the v2 migration
-- changes.
--
-- The file holds every SQL statement the v2 migration can execute. The TypeScript
-- migration only supplies runtime-derived values (the migration timestamp, the
-- fingerprints, the parent receipt digest and the sealed backup pair); every frozen
-- byte - the table DDL, the digests and the two canonical definition JSON documents -
-- lives here and is covered by the digest.
--
-- The `cp_a0_template_version` DDL below must stay byte-equal to the DDL derived from
-- the shipped base source (`researchSchemaSql()` plus the two frozen widenings). The
-- migration refuses to run when the two disagree, so this file cannot drift away from
-- the shipped schema.
--
-- @section template-version-table
CREATE TABLE IF NOT EXISTS cp_a0_template_version(
 template_id TEXT NOT NULL CHECK(template_id IN('local-short-film','personal-short-film','personal-research-film')), version INTEGER NOT NULL CHECK((template_id='personal-research-film' AND version IN(1,2)) OR (template_id IN('local-short-film','personal-short-film') AND version=1)), parent_version INTEGER,
 execution_digest TEXT NOT NULL CHECK(length(execution_digest)=64 AND ((template_id='local-short-film' AND execution_digest='b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32') OR (template_id='personal-short-film' AND execution_digest='4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f') OR (template_id='personal-research-film' AND version=1 AND execution_digest='1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c') OR (template_id='personal-research-film' AND version=2 AND execution_digest='43770358375e06b378909f1fe5668aaf5fb345f3619c5f6d063e0ebc607f7edc'))),
 capability_id TEXT NOT NULL CHECK(capability_id IN('clip.prepare','snapshot.render','qc.inspect','delivery.package')), capability_version TEXT NOT NULL CHECK(capability_version='1'),
 definition_json TEXT NOT NULL CHECK(json_valid(definition_json)), created_at TEXT NOT NULL,
 PRIMARY KEY(template_id,version), FOREIGN KEY(template_id,parent_version) REFERENCES cp_a0_template_version(template_id,version), CHECK(parent_version IS NULL OR parent_version<version));
-- @section template-version-triggers
CREATE TRIGGER IF NOT EXISTS cp_a0_template_version_update BEFORE UPDATE ON cp_a0_template_version BEGIN SELECT RAISE(ABORT,'IMMUTABLE_TEMPLATE_VERSION'); END;
CREATE TRIGGER IF NOT EXISTS cp_a0_template_version_delete BEFORE DELETE ON cp_a0_template_version BEGIN SELECT RAISE(ABORT,'IMMUTABLE_TEMPLATE_VERSION'); END;

-- @section receipt
CREATE TABLE IF NOT EXISTS research_template_v2_schema_receipt(
 id TEXT NOT NULL PRIMARY KEY CHECK(id='personal-research-film@2'),
 parent_receipt_sha256 TEXT NOT NULL CHECK(typeof(parent_receipt_sha256)='text' AND length(parent_receipt_sha256)=64 AND length(cast(parent_receipt_sha256 AS BLOB))=64 AND parent_receipt_sha256 NOT GLOB '*[^0-9a-f]*'),
 from_fingerprint TEXT NOT NULL CHECK(typeof(from_fingerprint)='text' AND length(from_fingerprint)=64 AND length(cast(from_fingerprint AS BLOB))=64 AND from_fingerprint NOT GLOB '*[^0-9a-f]*'),
 to_fingerprint TEXT NOT NULL CHECK(typeof(to_fingerprint)='text' AND length(to_fingerprint)=64 AND length(cast(to_fingerprint AS BLOB))=64 AND to_fingerprint NOT GLOB '*[^0-9a-f]*'),
 target_schema_sha256 TEXT NOT NULL CHECK(typeof(target_schema_sha256)='text' AND length(target_schema_sha256)=64 AND length(cast(target_schema_sha256 AS BLOB))=64 AND target_schema_sha256 NOT GLOB '*[^0-9a-f]*'),
 migration_sha256 TEXT NOT NULL CHECK(typeof(migration_sha256)='text' AND length(migration_sha256)=64 AND length(cast(migration_sha256 AS BLOB))=64 AND migration_sha256 NOT GLOB '*[^0-9a-f]*'),
 backup_path TEXT NOT NULL,
 backup_sha256 TEXT NOT NULL CHECK((backup_path='' AND backup_sha256='') OR (backup_path<>'' AND typeof(backup_sha256)='text' AND length(backup_sha256)=64 AND length(cast(backup_sha256 AS BLOB))=64 AND backup_sha256 NOT GLOB '*[^0-9a-f]*')));
CREATE TRIGGER IF NOT EXISTS research_template_v2_schema_receipt_no_update BEFORE UPDATE ON research_template_v2_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RESEARCH_TEMPLATE_V2_SCHEMA_RECEIPT'); END;
CREATE TRIGGER IF NOT EXISTS research_template_v2_schema_receipt_no_delete BEFORE DELETE ON research_template_v2_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RESEARCH_TEMPLATE_V2_SCHEMA_RECEIPT'); END;

-- @section baseline-row
-- The exact v1 historical row, materialised only when the lazy baseline is missing.
INSERT INTO cp_a0_template_version(template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at) VALUES('personal-research-film',1,NULL,'1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c','clip.prepare','1','{"capability_ids":["clip.prepare","snapshot.render","qc.inspect","delivery.package"],"composition":"fixed_research_v1","execution_digest":"1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c","stage_ids":["definition","sample","first_chapter","chapters","delivery"],"status":"published","template_id":"personal-research-film","template_version":1}',?);

-- @section v2-row
-- The unique v2 row. Its parent is the v1 historical row, which is why the baseline is
-- materialised first.
INSERT INTO cp_a0_template_version(template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at) VALUES('personal-research-film',2,1,'43770358375e06b378909f1fe5668aaf5fb345f3619c5f6d063e0ebc607f7edc','clip.prepare','1','{"capability_ids":["clip.prepare","snapshot.render","qc.inspect","delivery.package"],"composition":"fixed_research_v2","execution_digest":"43770358375e06b378909f1fe5668aaf5fb345f3619c5f6d063e0ebc607f7edc","stage_ids":["definition","sample","first_chapter","chapters","cover","delivery"],"status":"published","template_id":"personal-research-film","template_version":2}',?);

-- @section receipt-row
INSERT INTO research_template_v2_schema_receipt(id,parent_receipt_sha256,from_fingerprint,to_fingerprint,target_schema_sha256,migration_sha256,backup_path,backup_sha256) VALUES('personal-research-film@2',?,?,?,?,?,?,?);
