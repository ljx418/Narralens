import type {ReviewPart} from './agent-driven-types.js';

/** Public preview DTOs only: no Host paths, Task objects, file handles or authority. */
/** The five review parts a prepared preview carries. There is no sixth slot. */
export type PreparedPreviewPartKind='preview'|'narration'|'subtitles'|'shot_summary'|'rights_quality';

/** The real measured facts of one product. Never a project default and never a guess. */
export interface PreparedPreviewVideoFactsV1 {
 readonly kind:'video';
 readonly fps:{readonly num:number;readonly den:number};
 readonly frame_count:number;
}
export interface PreparedPreviewAudioFactsV1 {
 readonly kind:'audio';
 readonly sample_rate:number;
 readonly sample_count:number;
 readonly channels:number;
}
export interface PreparedPreviewTextFactsV1 {readonly kind:'text';}
export interface PreparedPreviewJsonFactsV1 {readonly kind:'json';}
export type PreparedPreviewMediaFactsV1=
 PreparedPreviewVideoFactsV1|PreparedPreviewAudioFactsV1|PreparedPreviewTextFactsV1|PreparedPreviewJsonFactsV1;

/** The timeline a preview belongs to. It is measured, not defaulted. */
export interface PreparedPreviewTimelineV1 {
 readonly fps:{readonly num:number;readonly den:number};
 readonly frame_count:number;
}

/** One real product of the preview. `object_id` is opaque; no path ever appears here. */
export interface PreparedPreviewPartV1 {
 readonly slot:PreparedPreviewPartKind;
 readonly object_id:string;
 readonly content_type:string;
 readonly bytes:number;
 readonly sha256:string;
 readonly media_facts:PreparedPreviewMediaFactsV1;
}

/**
 * The immutable receipt of one isolated prepared preview.
 *
 * The receipt is produced before any review package exists and never names one: the
 * package binds the receipt, so a package hash can never reference back into this
 * receipt. `receipt_digest` covers the deterministic canonical content, including the
 * measured fps and frame counts.
 */
export interface PreparedPreviewReceiptV1 {
 readonly format:'narralens.prepared-preview-receipt@1';
 readonly project_id:string;
 readonly run_id:string;
 readonly plan_version:1;
 readonly step_id:string;
 readonly execution_attempt:number;
 readonly prepared_job_id:string;
 readonly prepared_source_id:string;
 readonly source_digest:string;
 readonly plan_digest:string;
 readonly rights_digest:string;
 readonly producer_attempt:number;
 /** The measured video facts of the rendered preview. */
 readonly fps:{readonly num:number;readonly den:number};
 readonly frame_count:number;
 readonly parts:readonly PreparedPreviewPartV1[];
 /**
  * The identity of the tools that REALLY produced this preview — the Chromium and the
  * ffmpeg that ran, by absolute path and by digest — bound to the digest of the preview
  * part they produced.
  *
  * It is OPTIONAL, and its absence is meaningful rather than broken: an old receipt, a
  * test double, and a render whose tool identity could not be established all carry no
  * identity, and all stay readable. It is not filled in from an install directory, from
  * a version banner, from a cache, or from anything but what the render actually ran.
  */
 readonly renderer_identity?:PreparedPreviewRendererIdentityV1;
 readonly receipt_digest:string;
}

/**
 * One tool that really produced a preview.
 *
 * The path is absolute and normalized, and the digest is of that file's bytes. A name
 * alone is not an identity: two binaries can report the same version banner, so the
 * bytes are what make it this one.
 */
export interface PreparedPreviewToolIdentityV1 {
 readonly tool:string;
 readonly binary_path:string;
 readonly binary_sha256:string;
}

/**
 * The renderer identity of one prepared preview.
 *
 * `artifact_sha256` is the digest of the preview part this identity belongs to, so the
 * identity cannot be carried over to another artifact.
 */
export interface PreparedPreviewRendererIdentityV1 {
 readonly artifact_sha256:string;
 readonly tools:readonly PreparedPreviewToolIdentityV1[];
}

/**
 * What a receipt's renderer identity says about itself.
 *
 * `ABSENT` is the compatible case: the field is not there, and the receipt stays
 * readable. `INVALID` is the refusing case: the field IS there and it is not usable —
 * a malformed shape, or a digest that does not belong to the preview part. A receipt in
 * that state is not a receipt anyone may act on.
 */
export type PreparedPreviewRendererIdentityState='ABSENT'|'VALID'|'INVALID';

const RENDERER_IDENTITY_HASH=/^[a-f0-9]{64}$/;

/** Whether a path names a file rather than a command on a PATH. */
function isAbsoluteToolPath(value:string):boolean{
 return value.startsWith('/')||value.startsWith('\\\\')||/^[A-Za-z]:[\\/]/u.test(value);
}

/**
 * The state of a receipt's renderer identity.
 *
 * This is the READ-ONLY contract check. It does not compute anything and it does not
 * reach for the network: it looks at the receipt and at the digest of its own preview
 * part, and it says whether the identity is absent, usable, or unusable.
 */
export function preparedPreviewRendererIdentityState(
 receipt:{readonly parts:readonly PreparedPreviewPartV1[];readonly renderer_identity?:unknown},
):PreparedPreviewRendererIdentityState{
 const identity=receipt.renderer_identity;
 if(identity===undefined||identity===null)return 'ABSENT';
 if(typeof identity!=='object'||Array.isArray(identity))return 'INVALID';
 const record=identity as Record<string,unknown>;
 if(typeof record.artifact_sha256!=='string'||!RENDERER_IDENTITY_HASH.test(record.artifact_sha256))return 'INVALID';
 const tools=record.tools;
 if(!Array.isArray(tools))return 'INVALID';
 // An identity that names no tool is not an identity.
 if(tools.length===0)return 'INVALID';
 const named=new Set<string>();
 for(const tool of tools){
  if(tool===null||typeof tool!=='object')return 'INVALID';
  const entry=tool as Record<string,unknown>;
  if(typeof entry.tool!=='string'||entry.tool.length===0)return 'INVALID';
  // The same tool twice is not two tools. The producer collapses repeated launches of
  // one file into one entry, so a name that appears twice is not an identity of
  // anything — and it must not be carried into a receipt that claims to name the
  // tools that produced the preview.
  if(named.has(entry.tool))return 'INVALID';
  named.add(entry.tool);
  if(typeof entry.binary_path!=='string'||entry.binary_path.length===0||!isAbsoluteToolPath(entry.binary_path))return 'INVALID';
  if(typeof entry.binary_sha256!=='string'||!RENDERER_IDENTITY_HASH.test(entry.binary_sha256))return 'INVALID';
 }
 // The identity has to belong to THIS preview: the digest it names is the digest of the
 // preview part of the same receipt.
 const preview=receipt.parts.find(part=>part.slot==='preview');
 if(preview===undefined||preview.sha256!==record.artifact_sha256)return 'INVALID';
 return 'VALID';
}

/**
 * The controlled description of one review part.
 *
 * BRIDGE builds it from the real package and the verified receipt; PRODUCT checks it
 * against the current package and the project's playback clock before it plays anything.
 */
export interface PreviewMediaDescriptorV1 {
 readonly format:'narralens.review-media-descriptor@1';
 readonly project_id:string;
 readonly run_id:string;
 readonly package_id:string;
 readonly package_version:number;
 readonly package_digest:string;
 /** The complete original ReviewPart value. */
 readonly part:ReviewPart;
 readonly receipt_digest:string;
 readonly object_id:string;
 readonly content_type:string;
 readonly bytes:number;
 readonly sha256:string;
 readonly timeline:PreparedPreviewTimelineV1;
 readonly media_facts:PreparedPreviewMediaFactsV1;
}

/** Maximum bytes of a single controlled reader chunk, shared with UI consumers. */
export const PREPARED_REVIEW_MAX_READ_BYTES=1024*1024;
