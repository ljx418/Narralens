import { createHash } from 'node:crypto';

import type { RunGate } from '../../contracts/agent-driven-types.js';
import {
  COVER_CANDIDATE_DESCRIPTOR_FORMAT,
  COVER_CANDIDATE_REF,
  COVER_CANDIDATE_REF_PREFIX,
  type CoverCandidateDescriptorV1,
} from '../../contracts/cover-candidate.js';
import { PREPARED_REVIEW_MAX_READ_BYTES } from '../../contracts/prepared-preview.js';
import { ProductError, type TrustedCallerContext } from '../creative/trusted-context.js';
import type { ProductRepository, ProductTransaction } from '../creative/product-repository.js';
import type { CreativeProjectAuthority } from '../agent-driven/creative-project-authority.js';
import { MAX_COVER_BYTES } from './cover-candidate-media.js';
import {
  readProjectCoverCandidates,
  projectCoverRefusalCode,
  type ProjectCoverCandidate,
} from './project-cover-candidate.js';
import { projectCoverCandidateSetDigest } from './project-cover-adoption.js';
import { PrivateReadError, readPrivateFile } from './project-cover-private-read.js';
import { coverRootsOf } from './project-cover-roots.js';

/**
 * THE COVER CANDIDATE READ SIDE (NL-010 封面候选读侧 · 子票 A).
 *
 * 这一层是 **Host 私有**的：它不开公网路由，也不开新的工作台路由。两个面都走它：
 *
 * - **列举面**：`workbench.v1` / `cover.candidate.read`，回答「当前运行的当前封面包里
 *   有哪些候选、各自的字节摘要是多少、字节在哪个 ref 后面」；
 * - **字节面**：既有 review-media alias 上的第四种 ref 命名空间 `cover_ref_*`。
 *
 * 两个面走**同一条事实链**，链上有**两次** `CreativeProjectAuthority.ref`：
 *
 * 1. 当前运行 —— 用工作流服务自己的「当前运行」规则，不另造一个运行指针；
 * 2. 封面闸门 —— `run.checkpoint_json.gates` 里 `kind === 'cover'` 的那一条
 *    （`pending` 与 `accepted` 都算数：正在等决定的封面包正是要读的那一个，
 *    所以**不能**用只认 `accepted` 的 `acceptedCoverGate`）；
 * 3. review request —— `gate === 'cover'`、`state ∈ {pending, accepted}`、版本一致；
 * 4. **不可变包正文** —— `authority.ref`（精确 id + version + `package_digest`）；
 * 5. 包 preview part **按引用**命名的候选集 —— `{id, version, sha256}`；
 * 6. **候选集自己的不可变 artifact_version** —— `authority.ref`（精确 id + version）：
 *    `kind` 是 cover、正文的 `format` 是 `narralens.cover-candidates@1`、
 *    `project_id` / `set_id` 对得上，而且 `authority.ref` **自己重算正文摘要**并与行的
 *    `content_digest` 比对；
 * 7. **包引用摘要** —— 第 5 步的 `artifact_ref.sha256` 就是第 6 步那一行的摘要；
 * 8. **磁盘清单** —— `readProjectCoverCandidates` 把每个 PNG 重新读一遍、重新哈希、
 *    核对长度与 `relative_path` 前缀；
 * 9. **集摘要** —— 由磁盘上的事实算出的集摘要必须等于第 5/6/7 步的 `artifact_ref.sha256`。
 *
 * **第 6 步是「不能仅校验 covers.json」那句话的落点**：`covers.json` 只是第 8 步的
 * 磁盘清单，它自己**不是权威**；一个自己写的 `covers.json` 能冒充任何候选集，
 * 第 6 步那条 `artifact_version` 行才能证伪它。
 *
 * **盖章 ref 的材料**（MAIN 冻结，见合同 §16.2）：`session_ref` / 工程 / 运行 /
 * 包 id·version·digest / 集 id·version·digest / 候选 id / PNG 摘要。
 * 设计稿原来只拼 `project|set|cover`，那**发现不了同集换包**。
 *
 * **授权**：复用既有那套有界授权（活的可信 UI 会话），**不**新造持久权威、
 * **不**新造 binding 表、**不**写库。会话过期就重列。
 *
 * **交付**：路径只来自稳定私有读根；**安全打开**（`O_NOFOLLOW`）、`fstat` 必须是普通文件
 * 且长度等于记录字节数；**从这一个已校验的句柄**读出整份字节、重算摘要，
 * 不符即拒、一个字节都不发；交付从**有界不可变 buffer** 切片，
 * 单次读 ≤ `PREPARED_REVIEW_MAX_READ_BYTES`（1 MiB），整份 PNG ≤ 既有上限 16 MiB。
 *
 * **复核之后补上的两件事**（NL-010 封面候选读取独立复核 · 待修项 1 与 2）：
 *
 * 1. **异步读取之后重核绑定**。磁盘读取是异步的：事实读完到字节交付之间，
 *    运行、封面闸门、封面包或候选集的不可变版本都可能动。所以**列举返回前**和
 *    **媒体交付前**，都用**同一个鉴权会话**把属主、当前运行、闸门、包与候选集
 *    版本的**完整绑定**再核一遍；漂移即拒，已经握在手里的媒体**关闭**。
 * 2. **全链约束与有界读取**。字节不再用 `readFile` 整读到 EOF：从**私有读根的
 *    描述符**出发逐级打开（每一级 `O_NOFOLLOW` 且与父目录里的那个条目同一身份），
 *    末级文件也必须是那个名字指向的普通文件；**按上限读**并**验证读尾**
 *    （读的时候长了就拒）。落点是 `project-cover-private-read.ts`。
 */

const notFound = (message: string) => new ProductError('NOT_FOUND', message);
const stale = (message: string) => new ProductError('REVIEW_STALE', message);
const invalid = (message: string) => new ProductError('INVALID_REQUEST', message);


/** The format of the candidate set's own immutable body. */
const COVER_CANDIDATE_SET_FORMAT = 'narralens.cover-candidates@1';

/** The material the cover candidate reference is stamped from. */
const COVER_CANDIDATE_REF_MATERIAL = 'narralens.cover-candidate-ref@2';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The current run of a project, as this side needs it.
 *
 * It is the workflow service's own current-run selection, handed over as a port: this
 * module never grows a second run pointer of its own.
 */
export interface CoverCandidateCurrentRun {
  readonly run_id: string;
  readonly state: string;
  readonly gates: readonly RunGate[];
}

/** The port that answers "which run is this project's current run". */
export type CoverCandidateCurrentRunPort = (
  tx: ProductTransaction,
  project_id: string,
  caller: TrustedCallerContext,
) => CoverCandidateCurrentRun | null;

/** The facts of the cover a run is reviewing right now. */
export interface CoverCandidateFacts {
  readonly project_id: string;
  readonly run_id: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly package_digest: string;
  readonly candidate_set_id: string;
  readonly candidate_set_version: number;
  readonly candidate_set_digest: string;
  /** The candidates, read back from the private read root with their bytes re-hashed. */
  readonly candidates: readonly ProjectCoverCandidate[];
}

/**
 * The **binding** of one cover: the current run, the cover gate's package and the
 * candidate set's own immutable version, with their digests.
 *
 * This is the thing that has to be the SAME before and after an asynchronous read.
 * A run, a gate, a package or a set version that moved while the bytes were read is
 * not the cover the caller asked about, and the bytes are not served.
 */
export type CoverCandidateBinding = Pick<
  CoverCandidateFacts,
  'run_id' | 'package_id' | 'package_version' | 'package_digest'
  | 'candidate_set_id' | 'candidate_set_version' | 'candidate_set_digest'
>;

/**
 * The ownership check of the caller, as a port.
 *
 * It is asked **again after every asynchronous read**: the disk read and the byte read
 * are both awaits, and the owner of the project may have moved in between. The Host's
 * own authority check is the implementation; this module only decides WHEN it is asked.
 */
export type CoverCandidateOwnerPort = () => void;

/** Whether two bindings are the same binding. */
export function sameCoverCandidateBinding(
  left: CoverCandidateBinding,
  right: CoverCandidateBinding,
): boolean {
  return left.run_id === right.run_id
    && left.package_id === right.package_id
    && left.package_version === right.package_version
    && left.package_digest === right.package_digest
    && left.candidate_set_id === right.candidate_set_id
    && left.candidate_set_version === right.candidate_set_version
    && left.candidate_set_digest === right.candidate_set_digest;
}

/**
 * The stamped reference of one cover candidate.
 *
 * It binds the trusted session, the project, the run, the cover package (id, version and
 * digest), the candidate set (id, version and digest) and the named PNG's digest. A
 * package swap, a session change, a moved set or changed bytes all produce a different
 * reference, so a reference that was issued for other facts is not this one's.
 *
 * It is an **identifier**, never a credential and never a path: the bytes are served
 * only after the facts are read again and the reference is recomputed.
 */
export function coverCandidateRef(input: {
  readonly session_ref: string;
  readonly project_id: string;
  readonly run_id: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly package_digest: string;
  readonly candidate_set_id: string;
  readonly candidate_set_version: number;
  readonly candidate_set_digest: string;
  readonly cover_id: string;
  readonly sha256: string;
}): string {
  const material = [
    COVER_CANDIDATE_REF_MATERIAL,
    input.session_ref,
    input.project_id,
    input.run_id,
    input.package_id,
    String(input.package_version),
    input.package_digest,
    input.candidate_set_id,
    String(input.candidate_set_version),
    input.candidate_set_digest,
    input.cover_id,
    input.sha256,
  ].join('|');
  return `${COVER_CANDIDATE_REF_PREFIX}${createHash('sha256').update(material, 'utf8').digest('hex').slice(0, 32)}`;
}

/**
 * The durable facts of the cover a run is reviewing, read inside one transaction.
 *
 * Every step is a READ. Nothing here writes, and nothing here takes a fact from a
 * caller except the identity of the package the caller asked about.
 */
function readCoverCandidateDbFacts(input: {
  readonly authority: CreativeProjectAuthority;
  readonly tx: ProductTransaction;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly current_run: CoverCandidateCurrentRunPort;
  readonly expected?: {
    readonly run_id: string;
    readonly package_id: string;
    readonly package_version: number;
  };
}): CoverCandidateBinding {
  const projectId = input.project_id;
  // 1. THE CURRENT RUN: the workflow service's own selection, read now.
  const run = input.current_run(input.tx, projectId, input.caller);
  if (run === null) throw notFound('This project has no run to read a cover from.');
  if (run.state === 'cancelled' || run.state === 'failed') {
    throw new ProductError('RUN_PLAN_STALE', 'The run is not live.');
  }
  if (input.expected !== undefined && input.expected.run_id !== run.run_id) {
    throw notFound('The named run is not the current run of this project.');
  }
  // 2. THE COVER GATE: the run's own record of the cover it is reviewing. A gate that
  //    is neither pending nor accepted is not a cover anybody may read.
  const gate = run.gates.find((entry) => entry.kind === 'cover');
  if (gate === undefined) throw notFound('This run has no cover package.');
  if (gate.state !== 'pending' && gate.state !== 'accepted') {
    throw notFound('This run has no readable cover package.');
  }
  const packageId = gate.review_package_id;
  if (typeof packageId !== 'string' || packageId.length === 0) {
    throw notFound('This run has no cover package.');
  }
  if (input.expected !== undefined && input.expected.package_id !== packageId) {
    throw notFound('The named package is not the cover package of this run.');
  }
  // 3. THE REVIEW REQUEST of that package.
  const review = input.tx.get('review_request', {
    project_id: projectId,
    run_id: run.run_id,
    review_id: packageId,
  });
  if (review === null) throw notFound('No such cover review package.');
  if (review.gate !== 'cover') throw notFound('The review package is not a cover package.');
  if (review.state !== 'pending' && review.state !== 'accepted') {
    throw notFound('The cover review package is not readable.');
  }
  if (input.expected !== undefined && input.expected.package_version !== review.artifact_version) {
    throw notFound('The named version is not the version of this cover package.');
  }
  // 4. THE IMMUTABLE BODY of the package, proved by the project's own authority: the
  //    exact id, version and digest the review recorded. A body that moved is stale.
  const body = input.authority.ref(input.tx, projectId, {
    id: review.artifact_id,
    version: review.artifact_version,
    sha256: review.package_digest,
  });
  if (body.namespace !== 'artifact' || body.record.kind !== 'cover') {
    throw notFound('The cover review package body is missing.');
  }
  const document = body.record.content_json as unknown;
  if (!isRecord(document)) throw notFound('The cover review package body is missing.');
  if (document['package_id'] !== packageId) {
    throw notFound('The cover review package body names another package.');
  }
  if (document['version'] !== review.artifact_version) {
    throw notFound('The cover review package body names another version.');
  }
  // 5. THE CANDIDATE SET the preview part names BY REFERENCE.
  const parts = Array.isArray(document['parts']) ? document['parts'] : [];
  const preview = parts.find((part) => isRecord(part) && part['kind'] === 'preview');
  if (preview === undefined) throw notFound('The cover review package has no preview part.');
  const reference = preview['artifact_ref'];
  if (!isRecord(reference)) throw notFound('The cover review package names no usable candidate set.');
  const setId = reference['id'];
  const setVersion = reference['version'];
  const setDigest = reference['sha256'];
  if (typeof setId !== 'string' || setId.length === 0
    || typeof setVersion !== 'number' || !Number.isSafeInteger(setVersion)
    || typeof setDigest !== 'string' || setDigest.length === 0) {
    throw notFound('The cover review package names no usable candidate set.');
  }
  // 6. THE CANDIDATE SET's OWN immutable artifact version: the exact id and version
  //    the preview part names, its kind, its format, and the digest of its body —
  //    recomputed by the authority against the row's own digest.
  const set = input.authority.ref(input.tx, projectId, { id: setId, version: setVersion, sha256: setDigest });
  if (set.namespace !== 'artifact' || set.record.kind !== 'cover') {
    throw notFound('The cover candidate set is not a cover artifact of this project.');
  }
  const setDocument = set.record.content_json as unknown;
  if (!isRecord(setDocument) || setDocument['format'] !== COVER_CANDIDATE_SET_FORMAT) {
    throw notFound('The cover candidate set is not a usable candidate set.');
  }
  if (setDocument['project_id'] !== projectId || setDocument['set_id'] !== setId) {
    throw notFound('The cover candidate set belongs to another project.');
  }
  return {
    run_id: run.run_id,
    package_id: packageId,
    package_version: review.artifact_version,
    package_digest: review.package_digest,
    candidate_set_id: setId,
    candidate_set_version: setVersion,
    candidate_set_digest: setDigest,
  };
}

/**
 * Read the facts of the cover a run is reviewing right now.
 *
 * The durable facts are read in one transaction; the **disk inventory** is read outside
 * it, because a transaction callback is synchronous and a disk read is not. The two are
 * tied together by the set digest: the digest computed from the bytes on disk has to be
 * the digest the immutable package named, so a set that moved in between is refused
 * instead of served.
 *
 * The disk read is an **await**: while it is in flight the run, the cover gate, the
 * package or the candidate set's own immutable version may move. So the binding is read
 * **again after** the disk read, with the **same session**, and it has to be the same
 * binding. The ownership is asked again in the same place. A drift is refused here, not
 * served as a stale listing.
 */
export async function readCoverCandidateFacts(input: {
  readonly authority: CreativeProjectAuthority;
  readonly repository: ProductRepository;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly private_candidate_root: string;
  /** Every root the candidate set may live in: the read root and the write root. */
  readonly private_candidate_roots?: readonly string[] | undefined;
  readonly current_run: CoverCandidateCurrentRunPort;
  /** The ownership check, asked again after the asynchronous read. */
  readonly assert_owner: CoverCandidateOwnerPort;
  /** The package the caller asked about. Absent on the byte face: there the package is
   * the one the run's own cover gate points at. */
  readonly expected?: {
    readonly run_id: string;
    readonly package_id: string;
    readonly package_version: number;
  };
}): Promise<CoverCandidateFacts> {
  const projectId = input.project_id;
  input.assert_owner();
  const durable = await input.repository.transaction((tx) =>
    readCoverCandidateDbFacts({
      authority: input.authority,
      tx,
      caller: input.caller,
      project_id: projectId,
      current_run: input.current_run,
      ...(input.expected === undefined ? {} : { expected: input.expected }),
    }));
  // 8. THE DISK INVENTORY: every candidate is read back and re-hashed.
  let candidates: ProjectCoverCandidate[];
  try {
    candidates = await readProjectCoverCandidates({
      private_candidate_root: input.private_candidate_root,
      private_candidate_roots: input.private_candidate_roots,
      project_id: projectId,
      candidate_set_id: durable.candidate_set_id,
    });
  } catch (error) {
    // The cover vocabulary is private: it is folded into the codes the contract already
    // allows, exactly as the adoption does.
    throw new ProductError(projectCoverRefusalCode(error), 'The cover candidate set cannot be read.');
  }
  // 9. THE SET DIGEST: the bytes on disk are the bytes the immutable package named.
  if (projectCoverCandidateSetDigest(candidates) !== durable.candidate_set_digest) {
    throw stale('The cover candidate set differs from the one the review package named.');
  }
  // 10. THE BINDING, AGAIN. The disk read above was an await: a run, a gate, a package
  //     or a candidate set version that moved while the bytes were read is not the cover
  //     the caller asked about. The owner is asked again in the same breath.
  input.assert_owner();
  const again = await input.repository.transaction((tx) =>
    readCoverCandidateDbFacts({
      authority: input.authority,
      tx,
      caller: input.caller,
      project_id: projectId,
      current_run: input.current_run,
      ...(input.expected === undefined ? {} : { expected: input.expected }),
    }));
  if (!sameCoverCandidateBinding(durable, again)) {
    throw stale('The cover package changed while it was being read.');
  }
  return { project_id: projectId, ...durable, candidates };
}

/**
 * Prove that the binding of a cover is still the binding that was read.
 *
 * The same durable facts are read **again**, with the same session, and compared with
 * the binding that was read before. This is what the byte face uses **after** it has
 * read the bytes: the media it holds is closed when this refuses.
 */
export async function reassertCoverCandidateBinding(input: {
  readonly authority: CreativeProjectAuthority;
  readonly repository: ProductRepository;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly current_run: CoverCandidateCurrentRunPort;
  readonly binding: CoverCandidateBinding;
}): Promise<void> {
  const again = await input.repository.transaction((tx) =>
    readCoverCandidateDbFacts({
      authority: input.authority,
      tx,
      caller: input.caller,
      project_id: input.project_id,
      current_run: input.current_run,
      expected: {
        run_id: input.binding.run_id,
        package_id: input.binding.package_id,
        package_version: input.binding.package_version,
      },
    }));
  if (!sameCoverCandidateBinding(input.binding, again)) {
    throw stale('The cover package changed while it was being read.');
  }
}

/**
 * The descriptor of the candidates of one cover package.
 *
 * Every reference in it is stamped from the facts that were just read, so the listing
 * and the byte face agree on the identity of every candidate.
 */
export function coverCandidateDescriptor(facts: CoverCandidateFacts, sessionRef: string): CoverCandidateDescriptorV1 {
  const covers = [...facts.candidates]
    .sort((left, right) => left.frame_index - right.frame_index)
    .map((candidate) => ({
      cover_id: candidate.cover_id,
      frame_index: candidate.frame_index,
      media_type: candidate.media_type,
      bytes: candidate.bytes,
      width: candidate.width,
      height: candidate.height,
      sha256: candidate.sha256,
      ref: coverCandidateRef({
        session_ref: sessionRef,
        project_id: facts.project_id,
        run_id: facts.run_id,
        package_id: facts.package_id,
        package_version: facts.package_version,
        package_digest: facts.package_digest,
        candidate_set_id: facts.candidate_set_id,
        candidate_set_version: facts.candidate_set_version,
        candidate_set_digest: facts.candidate_set_digest,
        cover_id: candidate.cover_id,
        sha256: candidate.sha256,
      }),
    }));
  return {
    format: COVER_CANDIDATE_DESCRIPTOR_FORMAT,
    project_id: facts.project_id,
    run_id: facts.run_id,
    package_id: facts.package_id,
    package_version: facts.package_version,
    package_digest: facts.package_digest,
    candidate_set_id: facts.candidate_set_id,
    candidate_set_digest: facts.candidate_set_digest,
    covers,
  };
}

/** The handle the review-media alias serves. The same shape as every other ref there. */
export interface CoverCandidateMediaHandle {
  readonly content_type: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly etag: string;
  readonly read: (window: { readonly offset: number; readonly length: number }) => Promise<Uint8Array>;
  readonly close: () => Promise<void>;
}

/**
 * Open the bytes of ONE named cover candidate.
 *
 * The read is **anchored** and **bounded**: the chain from the private read root down to
 * the file is opened component by component, every one of them with `O_NOFOLLOW` and
 * with an identity check, and the file has to be the regular file its name points at.
 * The bytes are read from **that one handle**, at most the recorded length and never
 * beyond the bound of a cover candidate, and the **tail is checked**: a file that grew
 * while it was read is refused. The bytes are then re-hashed, and only what was
 * verified is delivered, from an immutable buffer.
 *
 * A file that was swapped is refused and not one byte of it is served.
 */
export async function openCoverCandidateMedia(input: {
  readonly private_candidate_root: string;
  /** Every root the candidate may live in: the read root and the write root. */
  readonly private_candidate_roots?: readonly string[] | undefined;
  readonly relative_path: string;
  readonly expected_sha256: string;
  readonly expected_bytes: number;
}): Promise<CoverCandidateMediaHandle> {
  let read: Awaited<ReturnType<typeof readPrivateFile>> | undefined;
  let first: unknown;
  // THE ROOTS ARE ASKED IN ORDER. A candidate that was produced into the write root
  // is served from there, and a candidate that was produced before that root existed
  // is served from the read root. The refusal of a root that does not carry the file
  // is not the refusal of the candidate: the next root is asked.
  for (const root of coverRootsOf({
    private_candidate_root: input.private_candidate_root,
    private_candidate_roots: input.private_candidate_roots,
  })) {
    try {
      read = await readPrivateFile({
        private_root: root,
        relative_path: input.relative_path,
        max_bytes: MAX_COVER_BYTES,
        expected_bytes: input.expected_bytes,
      });
      break;
    } catch (error) {
      if (first === undefined) first = error;
    }
  }
  if (read === undefined) {
    if (!(first instanceof PrivateReadError)) throw first;
    if (first.reason === 'TOO_LARGE') {
      throw invalid('The compiled cover is beyond the bound of a cover candidate.');
    }
    if (first.reason === 'PATH_REJECTED') {
      throw invalid('The compiled cover is not at a usable location.');
    }
    throw stale('The compiled cover is not the one that was recorded.');
  }
  const bytes = read.bytes;
  if (bytes.length !== input.expected_bytes) throw stale('The compiled cover is not the one that was recorded.');
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== input.expected_sha256) throw stale('The compiled cover is not the one that was recorded.');
  let closed = false;
  return {
    content_type: 'image/png',
    bytes: bytes.length,
    sha256: digest,
    etag: `"${digest}"`,
    read: async (window) => {
      if (closed) throw new ProductError('CAPABILITY_UNAVAILABLE', 'The media handle is closed.');
      if (!Number.isSafeInteger(window?.offset) || !Number.isSafeInteger(window?.length)
        || window.offset < 0 || window.length < 1 || window.length > PREPARED_REVIEW_MAX_READ_BYTES) {
        throw new ProductError('INVALID_REQUEST', 'The read window is not usable.');
      }
      if (window.offset + window.length > bytes.length) {
        throw new ProductError('INVALID_REQUEST', 'The read window is beyond the media.');
      }
      return new Uint8Array(bytes.subarray(window.offset, window.offset + window.length));
    },
    close: async () => { closed = true; },
  };
}

/**
 * Resolve one cover candidate reference to the candidate it names.
 *
 * The reference is not parsed: it is **recomputed** for every candidate of the current
 * cover package and compared. A reference that was issued for other facts — another
 * package, another session, another set, other bytes — matches nothing and is refused.
 */
export async function resolveCoverCandidateReference(input: {
  readonly authority: CreativeProjectAuthority;
  readonly repository: ProductRepository;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly private_candidate_root: string;
  /** Every root the candidate may live in: the read root and the write root. */
  readonly private_candidate_roots?: readonly string[] | undefined;
  readonly current_run: CoverCandidateCurrentRunPort;
  readonly session_ref: string;
  readonly reference: string;
  readonly assert_owner: CoverCandidateOwnerPort;
}): Promise<{ readonly facts: CoverCandidateFacts; readonly candidate: ProjectCoverCandidate; readonly relative_path: string }> {
  if (!COVER_CANDIDATE_REF.test(input.reference)) throw notFound('No such cover candidate.');
  const facts = await readCoverCandidateFacts({
    authority: input.authority,
    repository: input.repository,
    caller: input.caller,
    project_id: input.project_id,
    private_candidate_root: input.private_candidate_root,
    private_candidate_roots: input.private_candidate_roots,
    current_run: input.current_run,
    assert_owner: input.assert_owner,
  });
  const candidate = facts.candidates.find((entry) => coverCandidateRef({
    session_ref: input.session_ref,
    project_id: facts.project_id,
    run_id: facts.run_id,
    package_id: facts.package_id,
    package_version: facts.package_version,
    package_digest: facts.package_digest,
    candidate_set_id: facts.candidate_set_id,
    candidate_set_version: facts.candidate_set_version,
    candidate_set_digest: facts.candidate_set_digest,
    cover_id: entry.cover_id,
    sha256: entry.sha256,
  }) === input.reference);
  if (candidate === undefined) throw notFound('No such cover candidate.');
  return {
    facts,
    candidate,
    relative_path: candidate.relative_path,
  };
}

/**
 * Open the bytes of one cover candidate **for one session**.
 *
 * This is the whole byte face of the read side, in the order the facts have to be
 * proved:
 *
 *   1. the reference is resolved against the **current** facts (which are re-proved
 *      after the disk read);
 *   2. the bytes are read from the private root, anchored and bounded;
 *   3. the binding is proved **again**, with the same session, **after** the bytes were
 *      read, and the owner is asked again.
 *
 * A run, a gate, a package or a candidate set version that moved while the bytes were
 * read is refused here, and the media that was already opened is **closed**: the caller
 * never receives it, so it can never leak a byte of a cover that is no longer the one.
 */
export async function openCoverCandidateMediaForSession(input: {
  readonly authority: CreativeProjectAuthority;
  readonly repository: ProductRepository;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly private_candidate_root: string;
  /** Every root the candidate may live in: the read root and the write root. */
  readonly private_candidate_roots?: readonly string[] | undefined;
  readonly current_run: CoverCandidateCurrentRunPort;
  readonly session_ref: string;
  readonly reference: string;
  readonly assert_owner: CoverCandidateOwnerPort;
}): Promise<CoverCandidateMediaHandle> {
  const resolved = await resolveCoverCandidateReference({
    authority: input.authority,
    repository: input.repository,
    caller: input.caller,
    project_id: input.project_id,
    private_candidate_root: input.private_candidate_root,
    private_candidate_roots: input.private_candidate_roots,
    current_run: input.current_run,
    session_ref: input.session_ref,
    reference: input.reference,
    assert_owner: input.assert_owner,
  });
  const media = await openCoverCandidateMedia({
    private_candidate_root: input.private_candidate_root,
    private_candidate_roots: input.private_candidate_roots,
    relative_path: resolved.relative_path,
    expected_sha256: resolved.candidate.sha256,
    expected_bytes: resolved.candidate.bytes,
  });
  try {
    input.assert_owner();
    await reassertCoverCandidateBinding({
      authority: input.authority,
      repository: input.repository,
      caller: input.caller,
      project_id: input.project_id,
      current_run: input.current_run,
      binding: resolved.facts,
    });
  } catch (error) {
    // The media that was opened is closed before the refusal leaves: a cover that is no
    // longer the one the caller asked about is not handed out at all.
    await media.close();
    throw error;
  }
  return media;
}
