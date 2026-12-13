/**
 * NL-013 D-06 · the closed reason sets, in the creator's language.
 *
 * Both sets are closed by the contract: a chapter index refuses with exactly six
 * reasons and an anchor goes stale with exactly eleven. A reason that is not in the
 * set is not shown at all — the panel shows the raw reason code instead of a sentence
 * that was never reviewed.
 */

/** The six reasons a chapter index refuses with. */
export const CHAPTER_INDEX_REFUSAL_LABEL: Readonly<Record<string, string>> = {
  source_missing: "缺少已提交的来源",
  duplicate_id: "标识重复",
  ambiguous_membership: "归属多义",
  frame_conflict: "帧区间冲突",
  version_incompatible: "版本不兼容",
  invalid_facts: "事实无效",
};

/** The eleven reasons an anchor goes stale with. */
export const ANCHOR_STALE_LABEL: Readonly<Record<string, string>> = {
  version_incompatible: "版本不兼容",
  source_missing: "缺少已提交的来源",
  duplicate_id: "标识重复",
  ambiguous_membership: "归属多义",
  frame_conflict: "帧区间冲突",
  invalid_facts: "事实无效",
  project_mismatch: "不属于本工程",
  not_found: "目标已不存在",
  invalid_target: "目标无效",
  target_out_of_range: "目标超出区间",
  chapter_partition_missing: "章节划分缺失",
};

/** The sentence shown for a closed reason. An unknown code is shown as the code itself. */
export function reasonLabel(code: string, table: Readonly<Record<string, string>>): string {
  const known = table[code];
  return known === undefined ? code : known;
}
