#!/usr/bin/env python3
"""NL-013 · D-07 源级反例映射核对（离线、只读、仅 stdout）。

用法：
    python3 -B docs/execution/nl-013-six-chapter/witness_check.py ~/.local/state/narralens-v3-six/source-review.json

只读 R2 矩阵源、来源修订规范与本目录 partition.py；不写任何文件、不联网、
不触发 Host、媒体或 R6。逐条向 stdout 输出 JSON Lines：
每条历史反例一条可追溯记录，随后是自测用例，最后是汇总。

判定原则（docs/process/NL013_SOURCE_REVISION.md · D-07）：
  1. 先独立复算 R2 的完整反例多重集合，与输入逐条精确比对（漏/多/篡改/错节点）。
  2. 逐条用旧守卫复算原始分类，保留原冲突边与来源定位。
  3. 把原始 slot 映射到新分区业务字段，逐字段给出三值与可证性。
  4. 绑定按 D-07 六项（输入完整、类型、身份、摘要绑定、依赖、时序）加事实冲突逐项计算，
     不得用常量 binding_valid=False，也不得复用输入里的 proposed_stop 冒充证明。
  5. OTHER_VALUE / SECOND_VALUE 是符号值，不能确立任何业务事实。
  6. P-05 引用摘要必须是成品摘要，引用输入摘要即判否。
  7. 无法证明的语义显式列缺；本脚本任何情况下都不签发 PASS。

退出码：0 = 结构、完整性与自测全部通过（仍不签发 PASS）；
        1 = 任一必需字段缺失、多重集合不符、自测失败或来源身份不可证；
        2 = 用法错误。
"""
from __future__ import annotations

import collections
import hashlib
import json
import re
import sys
import types
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent                          # docs/execution
SPEC = BASE.parent / "process/NL013_SOURCE_REVISION.md"
R2 = BASE / "nl-014-consolidated-acceptance/NL013_MATRIX_FULL_REBUILD_CANDIDATE_R1_20261213_R2"
MATRIX = R2 / "matrix-source.json"
GUARDS = R2 / "validation/model_guards.py"
SOURCE_CHECK = HERE / "source_check.py"
PARTITION = HERE / "partition.py"

# 本脚本钉住的 partition.py 摘要：先验字节，再编译同一份字节。
PARTITION_SHA_PIN = "340fc11b87b6c46a274db1319fa7ef2e1759efe3581d928f062034141e8cbaf2"

PART = None  # 仅在摘要校验通过后由 load_partition() 装入；未校验前不执行


class SourceIdentityError(Exception):
    """来源身份不可证：必须在执行任何来源代码之前停止。"""


def load_partition(verified):
    """编译并执行已校验的 partition.py 字节；未校验或摘要不符则拒绝执行。"""
    global PART
    if verified.get("partition_sha") != PARTITION_SHA_PIN:
        raise SourceIdentityError("partition.py 摘要与本脚本钉住的摘要不符：%s != %s"
                                  % (verified.get("partition_sha"), PARTITION_SHA_PIN))
    module = types.ModuleType("partition")
    module.__file__ = str(PARTITION)
    exec(compile(verified["partition_bytes"], str(PARTITION), "exec"), module.__dict__)
    PART = module

EXPECTED_COUNTEREXAMPLES = 105
SYMBOLIC_VALUES = ("OTHER_VALUE", "SECOND_VALUE")
UNDETERMINED = "UNDETERMINED"
CAP_LINE = "if len(unclassified) < 8:"

TRUE = "TRUE"
FALSE = "FALSE"
UNK = "UNKNOWN"

REQUIRED_ITEM_KEYS = (
    "record_type", "index", "input_claim", "integrity", "source", "original_conflict",
    "witness", "witness_recheck", "slot_map", "field_mapping", "unmapped_source_slots",
    "binding", "decision", "missing_semantics",
)
REQUIRED_FIELD_KEYS = (
    "field", "kind", "derived", "decision_value", "provable", "reason", "slots_read",
    "basis", "identity_anchor", "anchors", "requires_digest", "digest_reference", "gaps",
)
REQUIRED_CHECK_KEYS = ("check", "d07_item", "verdict", "detail", "missing")
REQUIRED_SELFTEST_KEYS = ("record_type", "case", "expected", "observed", "ok")
REQUIRED_SUMMARY_KEYS = (
    "record_type", "input", "sources", "multiset", "binding", "edges", "unprovable_semantics",
    "selftest", "verdict", "pass_issued", "pass_blockers", "exit_code",
)

ANCHORS = {
    "FROZEN_LIST": {
        "kind": "digest",
        "required_by": "D-07 P-01：十件输入分别匹配冻结清单",
        "source_status": "NOT_ESTABLISHED",
        "evidence": "R2 未登记冻结清单对象；BOUND_INPUT 声明只给出截断摘要前缀与 SRC-Bxx 映射，"
                    "I-08/I-09 须复核者独立重算，I-05 为活文档须重读，I-10 记的是矩阵包自身起止 SHA",
    },
    "SAME_PACKAGE_REFERENCE": {
        "kind": "digest",
        "required_by": "D-07 P-02/P-03：同包独审",
        "source_status": "ESTABLISHED",
        "evidence": "PE-02/PF-02M 与 PE-03/PF-03M 条款把 AR-P02.package_sha256、"
                    "AR-P03.issuance.package_sha256 与 AR-P01.package_sha256 逐字比对",
    },
    "PROTECTED_INPUT_DIGEST": {
        "kind": "identity",
        "required_by": "D-07 P-04：受保护输入起止摘要相同",
        "source_status": "NOT_ESTABLISHED",
        "evidence": "P-04 的 AR-P04.start_sha256/end_sha256 由 R-R9-NOT-PRODUCED 与 "
                    "R-START-END-SHA-DIFFER 映射到 R9 写前写后摘要；来源未声明其为受保护输入摘要",
    },
    "ACTUAL_PRODUCT_DIGEST": {
        "kind": "digest",
        "required_by": "D-07 P-05：必须引用实际产出摘要，禁止以输入摘要替代",
        "source_status": "NOT_ESTABLISHED",
        "evidence": "R2 槽位空间中 AR-P04.end_sha256 只能取 UNDETERMINED/OTHER_VALUE/SECOND_VALUE，"
                    "没有实际产出摘要值",
    },
    "R9_PRODUCT_BINDING": {
        "kind": "identity",
        "required_by": "D-07 P-06：书面 R9_ACCEPTED 或 R9_RETURNED",
        "source_status": "NOT_ESTABLISHED",
        "evidence": "R2 的 P-06 条款只判 AR-P06.main_written_decision 枚举，未把书面裁定绑定到 R9 产物摘要",
    },
}

EVENT_RECORD_KEYS = (
    "subject", "action", "object", "scope", "issued_at", "effective_at", "consumed_at",
    "timezone", "clock_source", "artifact_sha256", "event_id",
)
ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")


# --------------------------------------------------------------------------- 基础工具


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def slot_str(key) -> str:
    return "|".join(str(part) for part in key)


def parse_slot(text):
    """把见证里的 slot 字符串还原成旧模型的键元组；形状不对返回 None。"""
    if not isinstance(text, str):
        return None
    parts = text.split("|")
    kind = parts[0]
    if kind in ("PRESENCE", "DIGESTANY") and len(parts) == 2:
        return (kind, parts[1])
    if kind in ("VALUE", "STATE") and len(parts) == 3:
        return (kind, parts[1], parts[2])
    if kind == "DIGEST" and len(parts) == 4:
        return (kind, parts[1], parts[2], parts[3])
    return None


def combine(values):
    """三值合取：任一假为假，全真为真，其余未知。"""
    if any(v == FALSE for v in values):
        return FALSE
    if all(v == TRUE for v in values):
        return TRUE
    return UNK


def to_partition_value(text):
    if text == TRUE:
        return True
    if text == FALSE:
        return False
    return PART.UNKNOWN


def guard_ref(ctx, source_edge):
    g = ctx["guard_by_source_edge"].get(source_edge)
    if g is None:
        return None
    return {
        "guard_id": g["guard_id"],
        "edge_id": g["edge_id"],
        "source_edge_id": g["source_edge_id"],
        "branch": g["branch"],
        "predicate_kind": g["predicate_kind"],
        "encoding_origin": g["encoding_origin"],
        "compiler_rule_hits": g["compiler_rule_hits"],
        "source_predicate_normalised": g["source_predicate_normalised"],
        "source_occurrence": g["source_occurrence"],
    }


# --------------------------------------------------------------------------- 来源装载


def read_and_verify(input_revision):
    """读同一份字节并逐项验 SHA。任一缺失或不符即标记停止，且不执行任何来源代码。"""
    problems = []
    stopped = False

    spec_bytes = SPEC.read_bytes()
    spec_sha = hashlib.sha256(spec_bytes).hexdigest()
    spec_text = spec_bytes.decode("utf-8")
    if input_revision is not None and input_revision != spec_sha:
        problems.append("输入 revision 与来源修订规范摘要不符：%s != %s" % (input_revision, spec_sha))
        stopped = True

    m = re.search(r"旧矩阵来源 SHA-256 为 `([0-9a-f]{64})`", spec_text)
    expected_matrix_sha = m.group(1) if m else None
    if expected_matrix_sha is None:
        problems.append("规范未声明旧矩阵来源 SHA-256，无法证明矩阵身份")
        stopped = True

    matrix_bytes = MATRIX.read_bytes()
    matrix_sha = hashlib.sha256(matrix_bytes).hexdigest()
    if expected_matrix_sha is not None and expected_matrix_sha != matrix_sha:
        problems.append("matrix-source.json 摘要与规范声明不符：%s != %s" % (matrix_sha, expected_matrix_sha))
        stopped = True

    sc_bytes = SOURCE_CHECK.read_bytes() if SOURCE_CHECK.exists() else b""
    sc_text = sc_bytes.decode("utf-8")
    g = re.search(r"sha\(evaluator\)=='([0-9a-f]{64})'", sc_text)
    expected_guards_sha = g.group(1) if g else None
    if expected_guards_sha is None:
        problems.append("source_check.py 未声明 model_guards.py 摘要，无法证明枚举器身份")
        stopped = True

    guard_bytes = GUARDS.read_bytes()
    guards_sha = hashlib.sha256(guard_bytes).hexdigest()
    if expected_guards_sha is not None and expected_guards_sha != guards_sha:
        problems.append("model_guards.py 摘要与 source_check.py 声明不符：%s != %s"
                        % (guards_sha, expected_guards_sha))
        stopped = True

    partition_bytes = PARTITION.read_bytes()
    partition_sha = hashlib.sha256(partition_bytes).hexdigest()
    if partition_sha != PARTITION_SHA_PIN:
        problems.append("partition.py 摘要与本脚本钉住的摘要不符：%s != %s"
                        % (partition_sha, PARTITION_SHA_PIN))
        stopped = True

    matrix = json.loads(matrix_bytes.decode("utf-8"))
    files_ok = True
    for f in matrix["files"]:
        if f.get("role") != "AUTHORITATIVE_SOURCE":
            continue
        p = R2 / f["path"]
        if not p.exists():
            files_ok = False
            problems.append("权威来源文件缺失：%s" % f["path"])
            continue
        if hashlib.sha256(p.read_bytes()).hexdigest() != f["sha256"]:
            files_ok = False
            problems.append("权威来源文件摘要不符：%s" % f["path"])
    if not files_ok:
        stopped = True

    return {
        "stopped": stopped,
        "problems": problems,
        "spec_text": spec_text,
        "spec_sha": spec_sha,
        "matrix": matrix,
        "matrix_sha": matrix_sha,
        "expected_matrix_sha": expected_matrix_sha,
        "guard_bytes": guard_bytes,
        "guards_sha": guards_sha,
        "expected_guards_sha": expected_guards_sha,
        "partition_bytes": partition_bytes,
        "partition_sha": partition_sha,
        "authoritative_files_ok": files_ok,
    }


def exec_guards(verified):
    """编译并执行已校验的枚举器字节；仅在内存中解除未分类显示上限。"""
    guard_src = verified["guard_bytes"].decode("utf-8")
    if CAP_LINE not in guard_src:
        raise SourceIdentityError("已校验的 model_guards.py 中没有未分类显示上限语句，无法在内存中解除上限")
    ns = {}
    exec(compile(guard_src.replace(CAP_LINE, "if True:"), str(GUARDS), "exec"), ns)
    return ns


def load_sources(verified):
    """全部来源身份已验通过后，编译同一份字节并构建节点上下文。"""
    problems = []
    spec_text = verified["spec_text"]
    spec_sha = verified["spec_sha"]
    matrix_sha = verified["matrix_sha"]
    guards_sha = verified["guards_sha"]
    expected_matrix_sha = verified["expected_matrix_sha"]
    expected_guards_sha = verified["expected_guards_sha"]
    files_ok = verified["authoritative_files_ok"]
    ns = exec_guards(verified)

    matrix = verified["matrix"]

    artifacts = {a["artifact_id"]: a for a in matrix["artifacts"]}
    nodes = {n["node_id"]: n for n in matrix["nodes"]}

    bound_inputs = {}
    for c in matrix["claims"]:
        if c.get("claim_kind") != "BOUND_INPUT":
            continue
        subject = c["subject_ids"][0] if c.get("subject_ids") else None
        if isinstance(subject, str) and re.match(r"^I-\d+$", subject):
            bound_inputs[subject] = {
                "claim_id": c["claim_id"],
                "source_role": c.get("source_role"),
                "status": c.get("status"),
                "statement": c.get("statement"),
                "source_occurrence": c.get("source_occurrence"),
            }

    authorities = {a["authority_id"]: a for a in matrix["authorities"]}

    input_side_fields = set()
    atom_inputs = set()
    for gd in matrix["guards"]:
        for atom in _walk(ns, gd.get("guard_atoms") or []):
            if atom["kind"] in ("artifact_digest_matches", "artifact_digest_differs"):
                input_side_fields.add((atom["artifact"], atom["field"]))
                atom_inputs.add(atom["input"])

    product_artifacts = set()
    for gd in matrix["guards"]:
        if "R-R9-NOT-PRODUCED" not in (gd.get("compiler_rule_hits") or []):
            continue
        for atom in _walk(ns, gd.get("guard_atoms") or []):
            if atom["kind"] == "artifact_absent":
                product_artifacts.add(atom["artifact"])

    if atom_inputs - set(bound_inputs):
        problems.append("守卫引用的输入项没有 BOUND_INPUT 定义：%s" % sorted(atom_inputs - set(bound_inputs)))

    spec_lines = spec_text.splitlines()
    ctx_all = {}
    for t in matrix["decision_tables"]:
        node_id = t["node_id"]
        if not node_id.startswith("P-"):
            continue
        guards = [gd for gd in matrix["guards"] if gd["guard_id"] in t["compiled_guard_ids"]]
        node = nodes[node_id]
        pre = list(node["precondition_artifacts"])
        compiled = [gd for gd in guards
                    if str(gd.get("guard_compilation_status", "")).startswith("COMPILED")
                    and gd.get("guard_expression")]
        atoms = []
        for gd in compiled:
            atoms.extend(gd.get("guard_atoms") or [])
        model = ns["SlotModel"](atoms)
        for art in pre:
            if art not in model.digest_inputs:
                model.presence.setdefault(art, ["ABSENT", "PRESENT"])
        model.precondition_sets[node_id] = list(pre)

        slots = []
        for art, dom in sorted(model.presence.items()):
            slots.append((("PRESENCE", art), dom))
        for (art, fld), dom in sorted(model.values.items()):
            slots.append((("VALUE", art, fld), dom))
        for (inp, art, fld), dom in sorted(model.digest.items()):
            slots.append((("DIGEST", inp, art, fld), dom))
        for (nd, st), dom in sorted(model.states.items()):
            slots.append((("STATE", nd, st), dom))
        digestany = [("DIGESTANY", inp) for inp in model.digest_inputs]

        rebuilt = ns["build_decision_table"](node_id, guards, pre)
        table_matches = all(rebuilt[x] == t[x] for x in
                            ("rows", "overlap_count", "unclassified_count", "evaluated_assignments"))
        if not table_matches:
            problems.append("%s：复算决策表与 R2 冻结表不一致" % node_id)
        if len(rebuilt["unclassified"]) != rebuilt["unclassified_count"]:
            problems.append("%s：解除显示上限后未分类列表仍不完整" % node_id)

        d07_row = None
        for line in spec_lines:
            if line.startswith("|" + node_id + "|"):
                d07_row = line
                break
        if d07_row is None:
            problems.append("规范 D-07 表中找不到 %s 行" % node_id)
        else:
            fallback = d07_row.split("|")[-2]
            if PART.FALLBACK[node_id] != fallback:
                problems.append("%s：D-07 兜底边与 partition.FALLBACK 不一致" % node_id)

        ctx_all[node_id] = {
            "node_id": node_id,
            "node": node,
            "table": t,
            "guards": guards,
            "compiled": compiled,
            "guard_by_source_edge": {gd["source_edge_id"]: gd for gd in guards},
            "precondition_artifacts": pre,
            "model": model,
            "slot_keys": [k for k, _ in slots],
            "slot_domains": {k: list(d) for k, d in slots},
            "digestany_keys": digestany,
            "digest_inputs": list(model.digest_inputs),
            "rebuilt": rebuilt,
            "d07_row": d07_row,
            "enumeration": rebuilt.get("enumeration"),
        }

    shared = {
        "matrix": matrix,
        "artifacts": artifacts,
        "nodes": nodes,
        "bound_inputs": bound_inputs,
        "authorities": authorities,
        "input_side_fields": input_side_fields,
        "product_artifacts": product_artifacts,
        "spec_sha": spec_sha,
        "matrix_sha": matrix_sha,
        "guards_sha": guards_sha,
        "expected_matrix_sha": expected_matrix_sha,
        "expected_guards_sha": expected_guards_sha,
        "authoritative_files_ok": files_ok,
    }
    return ctx_all, ns, shared, problems


def _walk(ns, atoms):
    return ns["_walk_atoms"](atoms)


# --------------------------------------------------------------------------- 映射表


def build_mapping(ctx_all, shared):
    """逐节点声明 新业务字段 <- 旧来源条款 的映射，含依据与锚点。"""
    mapping = {}

    # ---- P-01
    specs = []
    for i in range(1, 11):
        inp = "I-%02d" % i
        specs.append({
            "field": "input_%02d_match" % i,
            "kind": "DIGEST_MATCH",
            "params": {"input": inp, "artifact": "AR-P01", "field": "package_sha256"},
            "related_slots": ["DIGESTANY|" + inp],
            "basis_kind": "SOURCE_CLAUSE",
            "guards": ["PE-01", "PF-01"],
            "clause": "全部 I-01…I-10 摘要与 AR-P01 登记值逐字相等 / 任一 I-xx 缺失（F-MISSING）/ "
                      "任一已绑定输入的摘要与登记值不符（F-DRIFT）",
            "identity_subject": inp,
            "anchors": ["FROZEN_LIST"],
            "requires_digest": True,
            "digest_reference": {
                "new_requirement": "第 %d 件输入与冻结清单匹配" % i,
                "old_reference": "AR-P01.package_sha256 登记值",
                "anchor_match": False,
                "note": "旧条款比对对象是 AR-P01 登记值，新规范要求比对冻结清单；R2 未登记冻结清单对象",
            },
            "gaps": [],
        })
    for name, label in (("matrix_a_complete", "Matrix A"),
                        ("matrix_b_complete", "Matrix B"),
                        ("matrix_c_complete", "Matrix C")):
        specs.append({
            "field": name,
            "kind": "NO_SOURCE_SLOT",
            "params": {},
            "related_slots": [],
            "basis_kind": "NO_SOURCE_CLAUSE",
            "guards": ["PE-01"],
            "clause": "P-01 节点前置原文写有 I-01…I-10 + Matrix A/B/C，但前置产物表为空，"
                      "守卫原子不含任何矩阵产物，槽位空间里没有 %s 的完整性证据" % label,
            "identity_subject": label,
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": ["R2 槽位空间无 %s 完整性来源，三份矩阵齐全在新分区下不可证" % label],
        })
    specs.append({
        "field": "package_digest_match",
        "kind": "NO_SOURCE_SLOT",
        "params": {},
        "related_slots": ["PRESENCE|AR-P01", "VALUE|AR-P01|package_sha256"],
        "basis_kind": "NO_COMPARISON_ANCHOR",
        "guards": ["PE-01"],
        "clause": "旧条款只要求 AR-P01.package_sha256 已确定并与各输入摘要相等，"
                  "没有可与包摘要比对的冻结包摘要或三矩阵摘要槽位",
        "identity_subject": "AR-P01",
        "anchors": ["FROZEN_LIST"],
        "requires_digest": True,
        "digest_reference": {
            "new_requirement": "包摘要一致",
            "old_reference": "AR-P01.package_sha256 登记值本身",
            "anchor_match": False,
            "note": "缺少比对参照物，一致性无法判定",
        },
        "gaps": ["包摘要一致缺少可比对参照物，新分区下不可证"],
    })
    mapping["P-01"] = specs

    # ---- P-02
    mapping["P-02"] = [
        {
            "field": "same_package_audit",
            "kind": "CONJUNCTION",
            "params": {"operands": [
                {"kind": "PRESENCE", "artifact": "AR-P02"},
                {"kind": "EQUALS_FIELD", "a": "AR-P02", "fa": "package_sha256",
                 "b": "AR-P01", "fb": "package_sha256"},
                {"kind": "EQUALS_LITERAL", "artifact": "AR-P02", "field": "binding_digest_match",
                 "literal": "true"},
            ]},
            "related_slots": ["PRESENCE|AR-P01", "VALUE|AR-P01|package_sha256"],
            "basis_kind": "NEGATION_OF_SOURCE_FAILURE_CLAUSE",
            "guards": ["PF-02M"],
            "clause": "AR-P02 不存在 ∨ AR-P02.package_sha256 != AR-P01.package_sha256 ∨ "
                      "AR-P02.binding_digest_match == false",
            "identity_subject": "AR-P02",
            "anchors": ["SAME_PACKAGE_REFERENCE"],
            "requires_digest": True,
            "digest_reference": {
                "new_requirement": "同包独审",
                "old_reference": "AR-P02.package_sha256 与 AR-P01.package_sha256 逐字相等",
                "anchor_match": True,
                "note": "参照物一致，但槽位值只能是符号值或未确立",
            },
            "gaps": [],
        },
        {
            "field": "audit_pass",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P02", "field": "review_result", "literal": "REVIEW_PASS"},
            "related_slots": [],
            "basis_kind": "SOURCE_CLAUSE",
            "guards": ["PE-02"],
            "clause": "AR-P02.review_result == REVIEW_PASS",
            "identity_subject": "AR-P02",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": [],
        },
        {
            "field": "audit_not_pass",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P02", "field": "review_result", "literal": "REVIEW_NOT_PASS"},
            "related_slots": [],
            "basis_kind": "SOURCE_CLAUSE",
            "guards": ["PF-02N"],
            "clause": "AR-P02 存在 ∧ AR-P02.binding_digest_match == true ∧ "
                      "AR-P02.review_result == REVIEW_NOT_PASS",
            "identity_subject": "AR-P02",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": ["旧 PF-02N 还要求 binding_digest_match == true，新 audit_not_pass 字段本身不含绑定条件，"
                     "绑定由同一节点的 same_package_audit 与绑定门承担"],
        },
    ]

    # ---- P-02D
    mapping["P-02D"] = [
        {
            "field": "written_return_for_repair",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P02D", "field": "main_written_disposition",
                       "literal": "RETURN_FOR_REPAIR"},
            "related_slots": ["PRESENCE|AR-P02"],
            "basis_kind": "SOURCE_CLAUSE",
            "guards": ["PE-02D"],
            "clause": "AR-P02D.main_written_disposition == RETURN_FOR_REPAIR",
            "identity_subject": "AR-P02D",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": ["R2 的 P-02D 前置写明 AR-P02（F-NOTPASS），该资格在 P-02D 槽位空间中不可证"],
        },
    ]

    # ---- P-03
    mapping["P-03"] = [
        {
            "field": "same_package_audit",
            "kind": "CONJUNCTION",
            "params": {"operands": [
                {"kind": "PRESENCE", "artifact": "AR-P03"},
                {"kind": "EQUALS_FIELD", "a": "AR-P03", "fa": "issuance.package_sha256",
                 "b": "AR-P01", "fb": "package_sha256"},
                {"kind": "EQUALS_FIELD", "a": "AR-P02", "fa": "package_sha256",
                 "b": "AR-P01", "fb": "package_sha256"},
            ]},
            "related_slots": ["PRESENCE|AR-P02"],
            "basis_kind": "NEGATION_OF_SOURCE_FAILURE_CLAUSE",
            "guards": ["PF-03M"],
            "clause": "AR-P03 不存在 ∨ AR-P03.issuance.package_sha256 != AR-P01.package_sha256 ∨ "
                      "AR-P02.package_sha256 != AR-P01.package_sha256",
            "identity_subject": "AR-P03",
            "anchors": ["SAME_PACKAGE_REFERENCE"],
            "requires_digest": True,
            "digest_reference": {
                "new_requirement": "同包独审",
                "old_reference": "AR-P03.issuance.package_sha256 与 AR-P02.package_sha256 对 AR-P01.package_sha256",
                "anchor_match": True,
                "note": "参照物一致，但槽位值只能是符号值或未确立",
            },
            "gaps": [],
        },
        {
            "field": "audit_pass",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P02", "field": "review_result", "literal": "REVIEW_PASS"},
            "related_slots": [],
            "basis_kind": "SOURCE_CLAUSE",
            "guards": ["PE-03"],
            "clause": "AR-P02.review_result == REVIEW_PASS",
            "identity_subject": "AR-P02",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": [],
        },
        {
            "field": "written_issue_r9",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P03", "field": "main_written_decision", "literal": "ISSUE_R9"},
            "related_slots": [],
            "basis_kind": "SOURCE_CLAUSE",
            "guards": ["PE-03"],
            "clause": "AR-P03.main_written_decision == ISSUE_R9",
            "identity_subject": "AR-P03",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": [],
        },
        {
            "field": "bound_hold",
            "kind": "CONJUNCTION",
            "params": {"operands": [
                {"kind": "EQUALS_LITERAL", "artifact": "AR-P03", "field": "main_written_decision",
                 "literal": "HOLD"},
                {"kind": "FIELD_REF", "field": "same_package_audit"},
            ]},
            "related_slots": [],
            "basis_kind": "SOURCE_CLAUSE_PLUS_D05",
            "guards": ["PF-03H"],
            "clause": "AR-P03.main_written_decision == HOLD；D-05 要求授权缺失或绑定漂移的 P-03 走 PF-03M，"
                      "只有明确绑定的 HOLD 才走 PF-03H",
            "identity_subject": "AR-P03",
            "anchors": ["SAME_PACKAGE_REFERENCE"],
            "requires_digest": True,
            "digest_reference": {
                "new_requirement": "明确绑定的 HOLD",
                "old_reference": "PF-03H 条款本身不含绑定条件，绑定由 PF-03M 的否定式给出",
                "anchor_match": True,
                "note": "旧 PF-03H 只判 HOLD，绑定条件须由同节点 same_package_audit 补足",
            },
            "gaps": ["旧 PF-03H 不含绑定条件，新 bound_hold 需要同包绑定成立，二者不等价"],
        },
    ]

    # ---- P-04
    mapping["P-04"] = [
        {
            "field": "protected_input_digest_unchanged",
            "kind": "CONJUNCTION",
            "params": {"operands": [
                {"kind": "PRESENCE", "artifact": "AR-P04"},
                {"kind": "EQUALS_FIELD", "a": "AR-P04", "fa": "start_sha256",
                 "b": "AR-P04", "fb": "end_sha256"},
            ]},
            "related_slots": ["PRESENCE|AR-P03"],
            "basis_kind": "SOURCE_CLAUSE",
            "guards": ["PE-04", "PF-04"],
            "clause": "AR-P04 存在 ∧ AR-P04.start_sha256 与 AR-P04.end_sha256 均已登记 / "
                      "R9 未能产出，或起止 SHA 不一致",
            "identity_subject": "AR-P04",
            "anchors": ["PROTECTED_INPUT_DIGEST"],
            "requires_digest": True,
            "digest_reference": {
                "new_requirement": "受保护输入起止摘要相同",
                "old_reference": "AR-P04.start_sha256 与 AR-P04.end_sha256",
                "anchor_match": False,
                "note": "D-07 明示起止摘要专指受保护输入；R2 未声明 AR-P04 的起止摘要即受保护输入摘要",
            },
            "gaps": ["起止摘要的指称对象未由来源确立，受保护输入口径不可证"],
        },
        {
            "field": "write_set_verified",
            "kind": "NO_SOURCE_SLOT",
            "params": {},
            "related_slots": [],
            "basis_kind": "NO_SOURCE_CLAUSE",
            "guards": ["PE-04"],
            "clause": "P-04 节点输入原文写有 R9 票面精确输入/写集，但守卫原子与槽位空间不含任何写集证据",
            "identity_subject": "AR-P04",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": ["提交写集另验在 R2 槽位空间中无来源，新分区下不可证"],
        },
        {
            "field": "product_digest_verified",
            "kind": "NO_SOURCE_SLOT",
            "params": {},
            "related_slots": [],
            "basis_kind": "NO_SOURCE_CLAUSE",
            "guards": ["PE-04"],
            "clause": "成品摘要另验在 R2 的 P-04 条款中没有对应原子或槽位",
            "identity_subject": "AR-P04",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": ["成品摘要另验在 R2 槽位空间中无来源，新分区下不可证"],
        },
    ]

    # ---- P-05
    mapping["P-05"] = [
        {
            "field": "non_participant",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P05", "field": "reviewer_declared_not_participant",
                       "literal": "true"},
            "related_slots": ["PRESENCE|AR-P04"],
            "basis_kind": "SOURCE_CLAUSE",
            "guards": ["PE-05"],
            "clause": "AR-P05.reviewer_declared_not_participant == true",
            "identity_subject": "AR-P05",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": [],
        },
        {
            "field": "product_digest_cited",
            "kind": "EQUALS_FIELD",
            "params": {"a": "AR-P05", "fa": "bound_r9_sha256", "b": "AR-P04", "fb": "end_sha256"},
            "related_slots": ["VALUE|AR-P04|end_sha256"],
            "basis_kind": "SOURCE_CLAUSE",
            "guards": ["PE-05"],
            "clause": "AR-P05.bound_r9_sha256 == AR-P04.end_sha256",
            "identity_subject": "AR-P05",
            "anchors": ["ACTUAL_PRODUCT_DIGEST"],
            "requires_digest": True,
            "digest_reference": {
                "new_requirement": "引用实际产出摘要",
                "old_reference": "AR-P04.end_sha256（R9 成品摘要）",
                "anchor_match": True,
                "note": "指称对象是成品摘要，但槽位值只能是符号值或未确立，无法证明引用的是实际产出摘要",
            },
            "gaps": [],
        },
        {
            "field": "not_input_digest_substituted",
            "kind": "CLAUSE_LEVEL",
            "params": {"node": "P-05"},
            "related_slots": [],
            "basis_kind": "D07_P05_RULE",
            "guards": ["PE-05"],
            "clause": "D-07：P-05 必须引用实际产出摘要，禁止以输入摘要替代",
            "identity_subject": "AR-P05",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": [],
        },
        {
            "field": "no_blocking_finding",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P05", "field": "review_result",
                       "literal": "R9_REVIEW_NO_BLOCKER_NO_MAJOR"},
            "related_slots": [],
            "basis_kind": "LITERAL_NAME_READING",
            "guards": ["PE-05"],
            "clause": "AR-P05.review_result == R9_REVIEW_NO_BLOCKER_NO_MAJOR",
            "identity_subject": "AR-P05",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": ["旧模型只有复合字面量 R9_REVIEW_NO_BLOCKER_NO_MAJOR 与 NOT_PASS，"
                     "无法区分阻断与重大缺陷；NOT_PASS 侧两个新字段均不可判定"],
        },
        {
            "field": "no_major_defect",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P05", "field": "review_result",
                       "literal": "R9_REVIEW_NO_BLOCKER_NO_MAJOR"},
            "related_slots": [],
            "basis_kind": "LITERAL_NAME_READING",
            "guards": ["PE-05"],
            "clause": "AR-P05.review_result == R9_REVIEW_NO_BLOCKER_NO_MAJOR",
            "identity_subject": "AR-P05",
            "anchors": [],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": ["与 no_blocking_finding 共用同一复合字面量，二者不能独立取证"],
        },
    ]

    # ---- P-06
    mapping["P-06"] = [
        {
            "field": "written_r9_accepted",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P06", "field": "main_written_decision", "literal": "R9_ACCEPTED"},
            "related_slots": ["PRESENCE|AR-P05", "PRESENCE|AR-P06"],
            "basis_kind": "ENUM_MEMBER_SPLIT",
            "guards": ["PE-06"],
            "clause": "AR-P06.main_written_decision ∈ {R9_ACCEPTED, R9_RETURNED}",
            "identity_subject": "AR-P06",
            "anchors": ["R9_PRODUCT_BINDING"],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": [],
        },
        {
            "field": "written_r9_returned",
            "kind": "EQUALS_LITERAL",
            "params": {"artifact": "AR-P06", "field": "main_written_decision", "literal": "R9_RETURNED"},
            "related_slots": [],
            "basis_kind": "ENUM_MEMBER_SPLIT",
            "guards": ["PE-06"],
            "clause": "AR-P06.main_written_decision ∈ {R9_ACCEPTED, R9_RETURNED}",
            "identity_subject": "AR-P06",
            "anchors": ["R9_PRODUCT_BINDING"],
            "requires_digest": False,
            "digest_reference": None,
            "gaps": [],
        },
    ]

    for node_id, specs in mapping.items():
        declared = [s["field"] for s in specs]
        if sorted(declared) != sorted(PART.RULES[node_id]):
            raise AssertionError("映射表与 partition.RULES 字段不一致：%s" % node_id)
    return mapping


# --------------------------------------------------------------------------- 取值推导


def _read(assign, key):
    return assign.get(key)


def derive_operand(assign, op, derived_fields):
    kind = op["kind"]
    if kind == "PRESENCE":
        key = ("PRESENCE", op["artifact"])
        if key not in assign:
            return UNK, "无显式存在性槽位 %s" % slot_str(key), [slot_str(key)]
        v = assign[key]
        if v not in ("ABSENT", "PRESENT"):
            return UNK, "存在性取值 %r 非法" % (v,), [slot_str(key)]
        return (TRUE if v == "PRESENT" else FALSE), "存在性槽位取值 %s" % v, [slot_str(key)]
    if kind == "EQUALS_LITERAL":
        key = ("VALUE", op["artifact"], op["field"])
        if key not in assign:
            return UNK, "槽位 %s 不在见证中" % slot_str(key), [slot_str(key)]
        v = assign[key]
        if v == UNDETERMINED:
            return UNK, "字段未确立（UNDETERMINED），不能判定是否等于 %s" % op["literal"], [slot_str(key)]
        if v in SYMBOLIC_VALUES:
            return UNK, "%s 是符号值，不是来源登记值，不能据此判定是否等于 %s" % (v, op["literal"]), [slot_str(key)]
        return (TRUE if v == op["literal"] else FALSE), \
            "登记值 %s 与来源字面量 %s 比较" % (v, op["literal"]), [slot_str(key)]
    if kind == "EQUALS_FIELD":
        ka = ("VALUE", op["a"], op["fa"])
        kb = ("VALUE", op["b"], op["fb"])
        used = [slot_str(ka), slot_str(kb)]
        if ka not in assign or kb not in assign:
            return UNK, "槽位缺失，无法比较 %s 与 %s" % (slot_str(ka), slot_str(kb)), used
        va, vb = assign[ka], assign[kb]
        if va == UNDETERMINED or vb == UNDETERMINED:
            return UNK, "至少一侧未确立（UNDETERMINED），不能判定相等", used
        if va in SYMBOLIC_VALUES or vb in SYMBOLIC_VALUES:
            return UNK, "至少一侧为符号值（%s / %s），符号值不能证明登记摘要相等" % (va, vb), used
        return (TRUE if va == vb else FALSE), "两侧登记值 %s / %s" % (va, vb), used
    if kind == "DIGEST_MATCH":
        key = ("DIGEST", op["input"], op["artifact"], op["field"])
        if key not in assign:
            return UNK, "槽位 %s 不在见证中" % slot_str(key), [slot_str(key)]
        v = assign[key]
        if v == "MATCH":
            return TRUE, "旧模型摘要关系为 MATCH", [slot_str(key)]
        if v == "MISMATCH":
            return FALSE, "旧模型摘要关系为 MISMATCH（F-DRIFT）", [slot_str(key)]
        if v == "ABSENT":
            return FALSE, "输入缺失（F-MISSING），不可能与冻结清单匹配", [slot_str(key)]
        return UNK, "摘要关系为 %s，SEM-03 下既不匹配也不符" % v, [slot_str(key)]
    if kind == "FIELD_REF":
        name = op["field"]
        if name not in derived_fields:
            return UNK, "依赖字段 %s 尚未推导" % name, []
        return derived_fields[name]["derived"], "引用同节点字段 %s 的推导值" % name, []
    return UNK, "未知操作数类型 %s" % kind, []


def derive_clause_level(ctx, shared, node_id):
    """P-05 专用：被引用摘要的指称对象是否为成品摘要（条款级，来源原子判定）。"""
    input_side = shared["input_side_fields"]
    product_artifacts = shared["product_artifacts"]
    details = []
    verdict = TRUE
    seen = False
    for gd in ctx["compiled"]:
        for atom in _walk_any(gd.get("guard_atoms") or []):
            if atom["kind"] not in ("field_equal_to_field", "field_differs_from_field"):
                continue
            own = (atom["artifact"], atom["field"])
            other = (atom["other_artifact"], atom["other_field"])
            if own[0] != "AR-P05":
                continue
            seen = True
            if other[0] in product_artifacts:
                side = "PRODUCT"
            elif other in input_side or other[0] in ctx["digest_inputs"]:
                side = "INPUT"
            else:
                side = "UNKNOWN"
            details.append({
                "guard_id": gd["guard_id"],
                "cited_field": "%s.%s" % own,
                "counterpart": "%s.%s" % other,
                "counterpart_side": side,
            })
            if side == "INPUT":
                verdict = FALSE
            elif side == "UNKNOWN" and verdict != FALSE:
                verdict = UNK
    if not seen:
        return UNK, "P-05 守卫中没有可判定的引用摘要原子", []
    if verdict == TRUE:
        reason = "被引用摘要的指称对象均为 R9 成品产物字段，未以输入摘要替代"
    elif verdict == FALSE:
        reason = "被引用摘要的指称对象包含输入侧摘要字段，构成以输入摘要替代成品"
    else:
        reason = "被引用摘要的指称对象无法归类为成品或输入"
    return verdict, reason, details


def _walk_any(atoms):
    for atom in atoms:
        if atom["kind"] in ("and", "or"):
            for operand in atom["operands"]:
                for inner in _walk_any([operand]):
                    yield inner
        else:
            yield atom


def evaluate_fields(ctx, shared, mapping, assign, overrides=None):
    derived_fields = {}
    order = []
    for spec in mapping:
        field = spec["field"]
        kind = spec["kind"]
        slots_read = []
        operands = []
        if kind == "NO_SOURCE_SLOT":
            derived = UNK
            reason = "R2 槽位空间中没有可支撑该字段的来源条款"
        elif kind == "CLAUSE_LEVEL":
            derived, reason, clause_details = derive_clause_level(ctx, shared, ctx["node_id"])
            operands = clause_details
        elif kind == "CONJUNCTION":
            values = []
            reasons = []
            for op in spec["params"]["operands"]:
                val, why, used = derive_operand(assign, op, derived_fields)
                values.append(val)
                reasons.append("%s -> %s（%s）" % (op["kind"], val, why))
                slots_read.extend(used)
                operands.append({"kind": op["kind"], "params": op, "result": val, "reason": why})
            derived = combine(values)
            reason = "；".join(reasons)
        else:
            single_op = dict(spec["params"], kind=kind)
            derived, reason, used = derive_operand(assign, single_op, derived_fields)
            slots_read.extend(used)
            operands.append({"kind": kind, "params": spec["params"], "result": derived, "reason": reason})

        anchor_names = list(spec.get("anchors") or [])
        identity = resolve_identity(shared, spec.get("identity_subject"))
        provable = kind != "NO_SOURCE_SLOT"
        non_provable = []
        if not provable:
            non_provable.append("无来源槽位")
        if not identity["established"]:
            provable = False
            non_provable.append("身份锚点未登记：%s" % identity["subject"])
        injected = bool(overrides and overrides.get("anchors_established"))
        for name in anchor_names:
            if injected or ANCHORS[name]["source_status"] == "ESTABLISHED":
                continue
            provable = False
            non_provable.append("锚点 %s 未由来源确立" % name)

        decision_value = derived if provable else UNK
        entry = {
            "field": field,
            "kind": kind,
            "derived": derived,
            "decision_value": decision_value,
            "provable": provable,
            "reason": reason if provable else (reason + "；不可证：" + "、".join(non_provable)),
            "slots_read": [{"slot": s, "value": assign.get(parse_slot(s))} for s in sorted(set(slots_read))],
            "basis": {
                "basis_kind": spec["basis_kind"],
                "clause": spec["clause"],
                "guards": [guard_ref(ctx, se) for se in spec["guards"]],
                "d07_row": ctx["d07_row"],
            },
            "identity_anchor": identity,
            "anchors": [{"name": n, "kind": ANCHORS[n]["kind"], "required_by": ANCHORS[n]["required_by"],
                         "source_status": ("ESTABLISHED_BY_SELFTEST_INJECTION"
                                           if injected and ANCHORS[n]["source_status"] != "ESTABLISHED"
                                           else ANCHORS[n]["source_status"]),
                         "declared_source_status": ANCHORS[n]["source_status"],
                         "injected": bool(injected and ANCHORS[n]["source_status"] != "ESTABLISHED"),
                         "evidence": ANCHORS[n]["evidence"]}
                        for n in anchor_names],
            "requires_digest": bool(spec.get("requires_digest")),
            "digest_reference": spec.get("digest_reference"),
            "gaps": list(spec.get("gaps") or []),
            "operands": operands,
        }
        derived_fields[field] = entry
        order.append(field)
    return [derived_fields[f] for f in order], derived_fields


def resolve_identity(shared, subject):
    if subject is None:
        return {"subject": None, "kind": "NONE", "established": False, "detail": "映射未声明身份对象"}
    if subject in shared["artifacts"]:
        a = shared["artifacts"][subject]
        return {"subject": subject, "kind": "ARTIFACT", "established": True,
                "detail": "R2 产物登记：identity_status=%s existence_status=%s"
                          % (a.get("identity_status"), a.get("existence_status"))}
    if subject in shared["bound_inputs"]:
        b = shared["bound_inputs"][subject]
        return {"subject": subject, "kind": "BOUND_INPUT", "established": True,
                "detail": "BOUND_INPUT 声明 %s（source_role=%s）" % (b["claim_id"], b["source_role"])}
    return {"subject": subject, "kind": "UNREGISTERED", "established": False,
            "detail": "R2 的产物表与 BOUND_INPUT 声明中都没有该对象"}


# --------------------------------------------------------------------------- 旧模型复算


def parse_witness(item):
    """返回 (assignment, problems)。"""
    problems = []
    assign = {}
    witness = item.get("witness")
    if not isinstance(witness, list) or not witness:
        return {}, ["witness 缺失或不是非空列表"]
    for pos, entry in enumerate(witness):
        if not isinstance(entry, dict) or set(entry) != {"slot", "value"}:
            problems.append("witness[%d] 字段不是恰好 slot/value" % pos)
            continue
        key = parse_slot(entry["slot"])
        if key is None:
            problems.append("witness[%d] slot 形状非法：%r" % (pos, entry["slot"]))
            continue
        if key in assign:
            problems.append("witness 中重复槽位：%s" % entry["slot"])
            continue
        if not isinstance(entry["value"], str):
            problems.append("witness[%d] value 不是字符串" % pos)
            continue
        assign[key] = entry["value"]
    return assign, problems


def recheck_witness(ctx, ns, assign):
    expected = set(slot_str(k) for k in ctx["slot_keys"]) | set(slot_str(k) for k in ctx["digestany_keys"])
    got = set(slot_str(k) for k in assign)
    missing = sorted(expected - got)
    extra = sorted(got - expected)
    domain_violations = []
    for key, value in assign.items():
        if key[0] == "DIGESTANY":
            continue
        dom = ctx["slot_domains"].get(key)
        if dom is None:
            domain_violations.append({"slot": slot_str(key), "value": value, "domain": None,
                                      "problem": "槽位不在该节点的槽位空间内"})
        elif value not in dom:
            domain_violations.append({"slot": slot_str(key), "value": value, "domain": dom,
                                      "problem": "取值不在声明域内"})
    mirror_problems = []
    for key in ctx["digestany_keys"]:
        inp = key[1]
        digest_keys = [k for k in assign if k[0] == "DIGEST" and k[1] == inp]
        if not digest_keys:
            continue
        for dk in digest_keys:
            if assign.get(key) != assign.get(dk):
                mirror_problems.append({"digestany": slot_str(key), "digest": slot_str(dk),
                                        "digestany_value": assign.get(key), "digest_value": assign.get(dk)})
    structurally_valid = bool(assign) and ns["_assignment_valid"](assign, ctx["model"])
    return {
        "slot_space_exact": not missing and not extra,
        "missing_slots": missing,
        "extra_slots": extra,
        "domain_violations": domain_violations,
        "digestany_mirror_ok": not mirror_problems,
        "digestany_mirror_problems": mirror_problems,
        "structurally_valid": structurally_valid,
    }


def firing_edges(ctx, ns, assign):
    fired = []
    details = []
    for gd in ctx["compiled"]:
        groups = gd.get("guard_groups") or [gd["guard_atoms"]]
        hit = any(all(ns["evaluate"](atom, assign, ctx["model"]) for atom in group) for group in groups)
        details.append({
            "guard_id": gd["guard_id"],
            "edge_id": gd["edge_id"],
            "source_edge_id": gd["source_edge_id"],
            "fired": hit,
            "source_predicate_normalised": gd["source_predicate_normalised"],
            "compiler_rule_hits": gd["compiler_rule_hits"],
            "encoding_origin": gd["encoding_origin"],
            "source_occurrence": gd["source_occurrence"],
        })
        if hit:
            fired.append(gd["edge_id"])
    return fired, details


# --------------------------------------------------------------------------- 绑定检查


def check_event_record(rec):
    missing = [k for k in EVENT_RECORD_KEYS if not rec.get(k)]
    if missing:
        return False, "事件记录缺字段：%s" % missing
    for k in ("issued_at", "effective_at", "consumed_at"):
        if not ISO_RE.match(str(rec[k])):
            return False, "时间字段 %s 不是 UTC ISO 形式" % k
    if not rec.get("no_expiry"):
        if not rec.get("expires_at") or not ISO_RE.match(str(rec["expires_at"])):
            return False, "未声明无期限时必须给出到期时间"
        if not (rec["issued_at"] <= rec["effective_at"] <= rec["consumed_at"] < rec["expires_at"]):
            return False, "时序不满足 签发 ≤ 生效 ≤ 消费 < 到期"
    else:
        if not (rec["issued_at"] <= rec["effective_at"] <= rec["consumed_at"]):
            return False, "时序不满足 签发 ≤ 生效 ≤ 消费"
    if not re.match(r"^[0-9a-f]{64}$", str(rec["artifact_sha256"])):
        return False, "原件 SHA 不是 64 位十六进制"
    return True, "事件记录字段齐备且时序成立"


def binding_checks(ctx, shared, assign, fields, recheck, fired, declared_edges, overrides):
    checks = []
    node = ctx["node"]

    # 1 输入完整
    missing_items = []
    detail = []
    if recheck["missing_slots"]:
        missing_items.append("见证缺少槽位：%s" % recheck["missing_slots"])
    if recheck["extra_slots"]:
        missing_items.append("见证多出槽位：%s" % recheck["extra_slots"])
    for f in fields:
        if f["kind"] == "NO_SOURCE_SLOT":
            missing_items.append("字段 %s 在 R2 槽位空间中无来源" % f["field"])
    verdict = "PASS" if not missing_items else "FAIL"
    checks.append({"check": "input_complete", "d07_item": "输入完整", "verdict": verdict,
                   "detail": "槽位空间与字段来源逐项核对" if not missing_items else "；".join(detail + missing_items),
                   "missing": missing_items})

    # 2 类型
    type_missing = []
    for v in recheck["domain_violations"]:
        type_missing.append("槽位 %s 取值 %s 不在声明域 %s" % (v["slot"], v["value"], v["domain"]))
    for v in recheck["digestany_mirror_problems"]:
        type_missing.append("镜像槽位不一致：%s=%s vs %s=%s"
                            % (v["digestany"], v["digestany_value"], v["digest"], v["digest_value"]))
    if not recheck["structurally_valid"]:
        type_missing.append("见证不满足旧模型的结构约束（缺失产物与已定字段冲突等）")
    checks.append({"check": "type_ok", "d07_item": "类型", "verdict": "PASS" if not type_missing else "FAIL",
                   "detail": "取值域、镜像槽位与结构约束逐项核对" if not type_missing else "；".join(type_missing),
                   "missing": type_missing})

    # 3 身份
    identity_missing = []
    subjects = sorted({k[1] for k in assign if k[0] in ("PRESENCE", "DIGESTANY")})
    for s in subjects:
        if s in ctx["digest_inputs"]:
            continue
        res = resolve_identity(shared, s)
        if not res["established"]:
            identity_missing.append("见证引用的对象 %s 未在 R2 登记" % s)
    for f in fields:
        if not f["identity_anchor"]["established"]:
            identity_missing.append("字段 %s 的身份对象 %s 未登记"
                                    % (f["field"], f["identity_anchor"]["subject"]))
        for a in f["anchors"]:
            if a["kind"] == "identity" and a["source_status"] not in (
                    "ESTABLISHED", "ESTABLISHED_BY_SELFTEST_INJECTION"):
                identity_missing.append("字段 %s 的身份锚点 %s 未由来源确立：%s"
                                        % (f["field"], a["name"], a["evidence"]))
    checks.append({"check": "identity_bound", "d07_item": "身份",
                   "verdict": "PASS" if not identity_missing else "FAIL",
                   "detail": "见证对象与字段身份锚点逐项核对" if not identity_missing else "；".join(identity_missing),
                   "missing": identity_missing})

    # 4 摘要绑定
    digest_missing = []
    for f in fields:
        if not f["requires_digest"]:
            continue
        ref = f["digest_reference"] or {}
        if not ref.get("anchor_match"):
            digest_missing.append("字段 %s 的摘要参照物不一致：新要求 %s，旧条款 %s（%s）"
                                  % (f["field"], ref.get("new_requirement"), ref.get("old_reference"),
                                     ref.get("note")))
        symbolic = [s for s in f["slots_read"]
                    if s["value"] in SYMBOLIC_VALUES or s["value"] == UNDETERMINED
                    or s["value"] == "UNRESOLVED"]
        if symbolic:
            digest_missing.append("字段 %s 的摘要证据未确立：%s"
                                  % (f["field"], ["%s=%s" % (s["slot"], s["value"]) for s in symbolic]))
        for a in f["anchors"]:
            if a["kind"] == "digest" and a["source_status"] not in (
                    "ESTABLISHED", "ESTABLISHED_BY_SELFTEST_INJECTION"):
                digest_missing.append("字段 %s 的摘要锚点 %s 未由来源确立：%s"
                                      % (f["field"], a["name"], a["evidence"]))
    if not digest_missing:
        verdict = "NOT_APPLICABLE" if not any(f["requires_digest"] for f in fields) else "PASS"
        detail = "该节点字段不涉及摘要绑定" if verdict == "NOT_APPLICABLE" else "摘要参照物与取值逐项核对"
    else:
        verdict = "FAIL"
        detail = "；".join(digest_missing)
    checks.append({"check": "digest_binding", "d07_item": "摘要绑定", "verdict": verdict,
                   "detail": detail, "missing": digest_missing})

    # 5 依赖
    dep_missing = []
    for art in ctx["precondition_artifacts"]:
        key = ("PRESENCE", art)
        if key not in assign:
            dep_missing.append("前置产物 %s 没有存在性槽位，依赖不可证" % art)
        elif assign[key] != "PRESENT":
            dep_missing.append("前置产物 %s 在见证中为 %s，依赖不成立" % (art, assign[key]))
    checks.append({"check": "dependency_ok", "d07_item": "依赖",
                   "verdict": "PASS" if not dep_missing else "FAIL",
                   "detail": "R2 前置产物在见证中的存在性逐项核对" if not dep_missing else "；".join(dep_missing),
                   "missing": dep_missing})

    # 6 时序
    timing_missing = []
    event = overrides.get("event_record")
    if event is not None:
        ok, why = check_event_record(event)
        if ok:
            checks.append({"check": "timing_ok", "d07_item": "时序", "verdict": "PASS",
                           "detail": why, "missing": []})
        else:
            timing_missing.append(why)
            checks.append({"check": "timing_ok", "d07_item": "时序", "verdict": "FAIL",
                           "detail": why, "missing": timing_missing})
    else:
        req = node.get("required_authority")
        state = node.get("required_authority_state")
        if state == "DECLARED_IN_SOURCE" and req in shared["authorities"]:
            a = shared["authorities"][req]
            unknown = [k for k in ("action_time", "effective_time", "expiry_time")
                       if a.get(k, {}).get("status") != "KNOWN"]
            timing_missing.append("授权 %s 的 %s 为 UNKNOWN，无法证明签发 ≤ 生效 ≤ 消费 < 到期"
                                  % (req, unknown))
        else:
            timing_missing.append("来源未声明该节点所需授权（%s），见证也不含事件记录，"
                                  "主体/动作/对象/范围/签发/生效/到期/消费时间/时区/时钟来源/原件 SHA/事件 ID 全部缺证"
                                  % state)
        checks.append({"check": "timing_ok", "d07_item": "时序", "verdict": "UNKNOWN",
                       "detail": "；".join(timing_missing), "missing": timing_missing})

    # 7 事实冲突
    conflict_missing = []
    if len(fired) > 1:
        conflict_missing.append("旧正反谓词同时成立，事实冲突：%s" % fired)
        checks.append({"check": "no_fact_conflict", "d07_item": "旧正反谓词不同时成立", "verdict": "FAIL",
                       "detail": "旧模型对同一输入触发多条来源边：%s" % fired, "missing": conflict_missing})
    else:
        checks.append({"check": "no_fact_conflict", "d07_item": "旧正反谓词不同时成立", "verdict": "PASS",
                       "detail": "旧模型触发边 %s，无事实冲突" % fired, "missing": []})

    return checks


# --------------------------------------------------------------------------- 单条评估


def assess_item(item, index, ctx, shared, ns, mapping, overrides=None):
    overrides = overrides or {}
    node_id = item.get("node_id")
    assign, parse_problems = parse_witness(item)
    recheck = recheck_witness(ctx, ns, assign) if assign else {
        "slot_space_exact": False, "missing_slots": [], "extra_slots": [], "domain_violations": [],
        "digestany_mirror_ok": False, "digestany_mirror_problems": [], "structurally_valid": False,
    }
    recheck["parse_problems"] = parse_problems

    fired, guard_details = firing_edges(ctx, ns, assign) if assign else ([], [])
    declared_edges = item.get("edges")
    if declared_edges is None:
        declared_edges = []
    expected_kind = "OVERLAP" if len(fired) > 1 else ("UNCLASSIFIED" if not fired else "CLASSIFIED")
    edges_match = list(declared_edges) == list(fired)
    old_reproduced = (expected_kind == "OVERLAP" and edges_match) or                      (expected_kind == "UNCLASSIFIED" and not declared_edges) or                      (expected_kind == "CLASSIFIED" and edges_match)

    fields, derived_fields = evaluate_fields(ctx, shared, mapping, assign, overrides) if assign else ([], {})

    # slot -> 业务字段对照
    slot_map = []
    used_slots = {}
    for f in fields:
        for s in f["slots_read"]:
            used_slots.setdefault(s["slot"], []).append({"field": f["field"], "role": "FIELD_EVIDENCE"})
        for op in f["operands"]:
            for s in _operand_slots(op):
                used_slots.setdefault(s, []).append({"field": f["field"], "role": "FIELD_EVIDENCE"})
    for spec in mapping:
        for s in spec.get("related_slots") or []:
            used_slots.setdefault(s, []).append({"field": spec["field"], "role": "RELATED"})
    for art in ctx["precondition_artifacts"]:
        s = "PRESENCE|" + art
        used_slots.setdefault(s, []).append({"field": None, "role": "DEPENDENCY"})

    unmapped = []
    for key in sorted(assign, key=lambda k: (k[0], tuple(str(p) for p in k[1:]))):
        s = slot_str(key)
        entries = used_slots.get(s)
        if entries:
            slot_map.append({"slot": s, "value": assign[key],
                             "mapped_fields": sorted({e["field"] for e in entries if e["field"]}),
                             "roles": sorted({e["role"] for e in entries})})
        else:
            note = _unmapped_note(ctx, key)
            unmapped.append({"slot": s, "value": assign[key], "note": note})
            slot_map.append({"slot": s, "value": assign[key], "mapped_fields": [], "roles": ["UNMAPPED"],
                             "note": note})

    checks = binding_checks(ctx, shared, assign, fields, recheck, fired, declared_edges, overrides)
    binding_valid = all(c["verdict"] in ("PASS", "NOT_APPLICABLE") for c in checks) and         all(f["provable"] for f in fields)

    evidence = {f["field"]: to_partition_value(f["decision_value"]) for f in fields}
    new_edge = PART.decide(node_id, evidence, binding_valid=True if binding_valid else False)

    missing_semantics = []
    for c in checks:
        for m in c["missing"]:
            missing_semantics.append({"check": c["check"], "item": m})
    for f in fields:
        for g in f["gaps"]:
            missing_semantics.append({"check": "field_gap", "item": "%s：%s" % (f["field"], g)})
        if not f["provable"]:
            missing_semantics.append({"check": "field_provability",
                                      "item": "%s 不可证：%s" % (f["field"], f["reason"])})
    if ctx.get("enumeration") == "SYMMETRIC_REDUCTION":
        missing_semantics.append({"check": "enumeration",
                                  "item": "%s 使用对称约简枚举（域 %s），不能据此宣称完整重建通过"
                                          % (node_id, ctx["rebuilt"].get("domain_size"))})

    record = {
        "record_type": "counterexample_witness",
        "index": index,
        "injected_overrides": overrides,
        "input_claim": {
            "node_id": node_id,
            "declared_edges": list(declared_edges),
            "proposed_stop": item.get("proposed_stop"),
        },
        "integrity": {
            "multiset_matched": None,
            "expected_kind": expected_kind,
            "declared_edges": list(declared_edges),
            "recomputed_edges": list(fired),
            "edges_match": edges_match,
            "old_classification_reproduced": old_reproduced,
            "proposed_stop_claim": item.get("proposed_stop"),
            "proposed_stop_matches_d07_fallback": item.get("proposed_stop") == PART.FALLBACK.get(node_id),
            "proposed_stop_used_as_proof": False,
        },
        "source": {
            "node_source_occurrence": ctx["node"].get("source_occurrence"),
            "node_precondition_raw": ctx["node"].get("precondition_raw"),
            "node_input_raw": ctx["node"].get("input_raw"),
            "node_output_raw": ctx["node"].get("output_raw"),
            "node_required_authority": ctx["node"].get("required_authority"),
            "node_required_authority_state": ctx["node"].get("required_authority_state"),
            "d07_row": ctx["d07_row"],
            "guards": [guard_ref(ctx, gd["source_edge_id"]) for gd in ctx["guards"]],
        },
        "original_conflict": {
            "kind": expected_kind,
            "preserved_edges": list(fired),
            "preserved": True,
            "old_guard_evaluation": guard_details,
        },
        "witness": item.get("witness"),
        "witness_recheck": recheck,
        "slot_map": slot_map,
        "field_mapping": fields,
        "unmapped_source_slots": unmapped,
        "binding": {
            "checks": checks,
            "binding_valid": binding_valid,
            "binding_valid_source": "由 %d 项检查与字段可证性逐项计算，非常量" % len(checks),
            "missing": [m for c in checks for m in c["missing"]],
        },
        "decision": {
            "new_edge": new_edge,
            "decided_by": "partition.decide(node, evidence, binding_valid)",
            "evidence_passed": {k: ("TRUE" if v is True else "FALSE" if v is False else "UNKNOWN")
                                for k, v in evidence.items()},
            "binding_valid_used": binding_valid,
            "unique_edge": True,
            "fallback_edge": PART.FALLBACK[node_id],
            "fallback_reasons_collapsed": [c["check"] for c in checks if c["verdict"] not in ("PASS", "NOT_APPLICABLE")],
            "input_proposed_stop": item.get("proposed_stop"),
            "proposed_stop_used_as_proof": False,
        },
        "missing_semantics": missing_semantics,
    }
    return record


def _operand_slots(op):
    params = op.get("params") or {}
    kind = op.get("kind")
    if kind == "PRESENCE":
        return ["PRESENCE|" + params["artifact"]]
    if kind == "EQUALS_LITERAL":
        return ["VALUE|%s|%s" % (params["artifact"], params["field"])]
    if kind == "EQUALS_FIELD":
        return ["VALUE|%s|%s" % (params["a"], params["fa"]), "VALUE|%s|%s" % (params["b"], params["fb"])]
    if kind == "DIGEST_MATCH":
        return ["DIGEST|%s|%s|%s" % (params["input"], params["artifact"], params["field"])]
    return []


def _unmapped_note(ctx, key):
    if key[0] == "DIGESTANY":
        return "旧模型镜像槽位，只服务 _presence_of，不单独承载新业务字段"
    return "该原始 slot 在新分区下没有对应业务字段，须由上游确认是否可约简"


# --------------------------------------------------------------------------- 多重集合


def canonical_key(node_id, edges, witness):
    return (node_id, tuple(edges or ()), tuple(sorted((w.get("slot"), w.get("value")) for w in witness)))


def recompute_counterexamples(ctx_all):
    items = []
    for node_id, ctx in sorted(ctx_all.items()):
        rb = ctx["rebuilt"]
        for c in rb["overlaps"]:
            items.append({"node_id": node_id, "edges": list(c["edges"]), "witness": c["witness"]})
        for c in rb["unclassified"]:
            items.append({"node_id": node_id, "witness": c["witness"]})
    return items


def compare_multiset(input_items, recomputed):
    a = collections.Counter(canonical_key(i["node_id"], i.get("edges"), i["witness"]) for i in input_items)
    b = collections.Counter(canonical_key(i["node_id"], i.get("edges"), i["witness"]) for i in recomputed)
    missing = b - a
    extra = a - b
    return {
        "expected_total": sum(b.values()),
        "input_total": sum(a.values()),
        "missing": [{"node_id": k[0], "edges": list(k[1]), "witness": [dict(slot=s, value=v) for s, v in k[2]],
                     "count": v} for k, v in sorted(missing.items(), key=lambda x: str(x[0]))],
        "extra": [{"node_id": k[0], "edges": list(k[1]), "witness": [dict(slot=s, value=v) for s, v in k[2]],
                   "count": v} for k, v in sorted(extra.items(), key=lambda x: str(x[0]))],
        "exact": not missing and not extra,
        "counter": a,
        "expected_counter": b,
    }


def schema_validate(items):
    """反例条目形状校验：缺字段、非法或重复 slot 一律清楚报错。"""
    problems = []
    for pos, item in enumerate(items):
        if not isinstance(item, dict):
            problems.append("第 %d 条不是对象" % pos)
            continue
        keys = set(item)
        for req in ("node_id", "witness", "proposed_stop"):
            if req not in item:
                problems.append("第 %d 条缺字段 %s" % (pos, req))
        unknown = keys - {"node_id", "witness", "proposed_stop", "edges"}
        if unknown:
            problems.append("第 %d 条含未声明字段 %s" % (pos, sorted(unknown)))
        if "node_id" in item and (not isinstance(item["node_id"], str) or not item["node_id"]):
            problems.append("第 %d 条 node_id 不是非空字符串" % pos)
        if "proposed_stop" in item and (not isinstance(item["proposed_stop"], str) or not item["proposed_stop"]):
            problems.append("第 %d 条 proposed_stop 不是非空字符串" % pos)
        if "edges" in item:
            edges = item["edges"]
            if not isinstance(edges, list) or len(edges) < 2 or \
                    not all(isinstance(e, str) and e for e in edges):
                problems.append("第 %d 条 edges 形状非法" % pos)
        if "witness" in item:
            w = item["witness"]
            if not isinstance(w, list) or not w:
                problems.append("第 %d 条 witness 不是非空列表" % pos)
            else:
                seen = set()
                for j, entry in enumerate(w):
                    if not isinstance(entry, dict) or set(entry) != {"slot", "value"}:
                        problems.append("第 %d 条 witness[%d] 字段不是恰好 slot/value" % (pos, j))
                        continue
                    slot = entry["slot"]
                    value = entry["value"]
                    if not isinstance(slot, str) or parse_slot(slot) is None:
                        problems.append("第 %d 条 witness[%d] slot 缺失或形状非法：%r" % (pos, j, slot))
                        continue
                    if not isinstance(value, str) or not value:
                        problems.append("第 %d 条 witness[%d] value 不是非空字符串" % (pos, j))
                        continue
                    if slot in seen:
                        problems.append("第 %d 条 witness 出现重复 slot：%s" % (pos, slot))
                        continue
                    seen.add(slot)
    return problems


def validate_input(raw):
    """exec 之前的输入闸门：status、revision 与整体形状任一不合即拒绝执行来源代码。"""
    problems = []
    if not isinstance(raw, dict):
        return ["输入顶层不是对象"]
    status = raw.get("status")
    if status != "SOURCE_REVIEW_ONLY":
        problems.append("输入 status 必须为 SOURCE_REVIEW_ONLY，实际为 %r" % (status,))
    revision = raw.get("revision")
    if not isinstance(revision, str) or not revision:
        problems.append("输入 revision 缺失或为空")
    elif not re.match(r"^[0-9a-f]{64}$", revision):
        problems.append("输入 revision 不是 64 位小写十六进制：%r" % (revision,))
    for key in ("status", "revision", "counterexamples"):
        if key not in raw:
            problems.append("输入缺顶层字段 %s" % key)
    items = raw.get("counterexamples")
    if not isinstance(items, list):
        problems.append("counterexamples 不是列表")
        return problems
    problems.extend(schema_validate(items))
    return problems


# --------------------------------------------------------------------------- 自测


def synthetic_ctx(ctx, overrides):
    """自测用：在内存里补齐锚点与事件记录，明确标记为合成。"""
    new_ctx = dict(ctx)
    new_ctx["overrides"] = overrides
    return new_ctx


def run_selftest(input_items, recomputed, ctx_all, shared, ns, mapping):
    cases = []

    def add(name, expected, observed, ok):
        cases.append({"record_type": "selftest_case", "case": name, "expected": expected,
                      "observed": observed, "ok": bool(ok)})

    # 正例 A：真实输入整体通过完整性与多重集合核对
    cmp_real = compare_multiset(input_items, recomputed)
    add("positive_genuine_multiset",
        {"exact": True, "expected_total": EXPECTED_COUNTEREXAMPLES, "input_total": EXPECTED_COUNTEREXAMPLES},
        {"exact": cmp_real["exact"], "expected_total": cmp_real["expected_total"],
         "input_total": cmp_real["input_total"], "missing": len(cmp_real["missing"]),
         "extra": len(cmp_real["extra"])},
        cmp_real["exact"] and cmp_real["expected_total"] == EXPECTED_COUNTEREXAMPLES
        and cmp_real["input_total"] == EXPECTED_COUNTEREXAMPLES)

    # 正例 B：补齐锚点与事件记录后，绑定成立并签出业务边（证明 binding_valid 不是常量）
    p06 = ctx_all["P-06"]
    item06 = {"node_id": "P-06", "witness": [
        {"slot": "PRESENCE|AR-P05", "value": "PRESENT"},
        {"slot": "PRESENCE|AR-P06", "value": "PRESENT"},
        {"slot": "VALUE|AR-P06|main_written_decision", "value": "R9_ACCEPTED"},
    ], "proposed_stop": PART.FALLBACK["P-06"]}
    overrides06 = {
        "anchors_established": True,
        "event_record": {
            "subject": "SYNTHETIC_MAIN", "action": "SYNTHETIC_WRITTEN_DECISION", "object": "AR-P06",
            "scope": "SYNTHETIC_SCOPE", "issued_at": "2026-01-01T00:00:00Z",
            "effective_at": "2026-01-01T00:00:00Z", "consumed_at": "2026-01-01T01:00:00Z",
            "expires_at": "2026-01-02T00:00:00Z", "no_expiry": False, "timezone": "UTC",
            "clock_source": "SYNTHETIC_CLOCK", "artifact_sha256": "0" * 64,
            "event_id": "SYNTHETIC-EVENT-0001",
        },
    }
    rec06 = assess_item(item06, -1, p06, shared, ns, mapping["P-06"], overrides06)
    add("positive_synthetic_bound_P06",
        {"binding_valid": True, "new_edge": "PE-06:R9_ACCEPTED"},
        {"binding_valid": rec06["binding"]["binding_valid"], "new_edge": rec06["decision"]["new_edge"],
         "injected": ["anchors", "event_record"]},
        rec06["binding"]["binding_valid"] is True and rec06["decision"]["new_edge"] == "PE-06:R9_ACCEPTED")

    # 正例 C：P-02D 补齐事件记录后签出 PE-02D
    p02d = ctx_all["P-02D"]
    item02d = {"node_id": "P-02D", "witness": [
        {"slot": "PRESENCE|AR-P02", "value": "PRESENT"},
        {"slot": "VALUE|AR-P02D|main_written_disposition", "value": "RETURN_FOR_REPAIR"},
    ], "proposed_stop": PART.FALLBACK["P-02D"]}
    overrides02d = {"anchors_established": True, "event_record": dict(overrides06["event_record"],
                                                                     object="AR-P02D",
                                                                     event_id="SYNTHETIC-EVENT-0002")}
    rec02d = assess_item(item02d, -1, p02d, shared, ns, mapping["P-02D"], overrides02d)
    add("positive_synthetic_bound_P02D",
        {"binding_valid": True, "new_edge": "PE-02D"},
        {"binding_valid": rec02d["binding"]["binding_valid"], "new_edge": rec02d["decision"]["new_edge"]},
        rec02d["binding"]["binding_valid"] is True and rec02d["decision"]["new_edge"] == "PE-02D")

    # 反例 D：符号值不得确立业务事实（两侧同为 SECOND_VALUE 也不得判同包成立）
    p02 = ctx_all["P-02"]
    item_sym = {"node_id": "P-02", "witness": [
        {"slot": "PRESENCE|AR-P01", "value": "PRESENT"},
        {"slot": "PRESENCE|AR-P02", "value": "PRESENT"},
        {"slot": "VALUE|AR-P01|package_sha256", "value": "SECOND_VALUE"},
        {"slot": "VALUE|AR-P02|package_sha256", "value": "SECOND_VALUE"},
        {"slot": "VALUE|AR-P02|binding_digest_match", "value": "true"},
        {"slot": "VALUE|AR-P02|review_result", "value": "REVIEW_PASS"},
        {"slot": "VALUE|AR-P02|reviewer_declared_not_participant", "value": "true"},
    ], "proposed_stop": PART.FALLBACK["P-02"]}
    rec_sym = assess_item(item_sym, -1, p02, shared, ns, mapping["P-02"],
                          {"anchors_established": True, "event_record": overrides06["event_record"]})
    sym_field = next(f for f in rec_sym["field_mapping"] if f["field"] == "same_package_audit")
    add("negative_symbolic_value_not_a_fact",
        {"same_package_audit": "UNKNOWN", "new_edge": "PF-02M"},
        {"same_package_audit": sym_field["decision_value"], "new_edge": rec_sym["decision"]["new_edge"],
         "derived": sym_field["derived"]},
        sym_field["decision_value"] == UNK and rec_sym["decision"]["new_edge"] == "PF-02M")

    # 反例 E：篡改取值（域内）
    tampered = json.loads(json.dumps(input_items))
    target = next(i for i, x in enumerate(tampered) if x["node_id"] == "P-02D")
    tampered[target]["witness"][1]["value"] = "RETURN_FOR_REPAIR"
    cmp_t = compare_multiset(tampered, recomputed)
    add("negative_tampered_in_domain", {"detected": True},
        {"missing": len(cmp_t["missing"]), "extra": len(cmp_t["extra"]), "exact": cmp_t["exact"]},
        (not cmp_t["exact"]) and (cmp_t["missing"] or cmp_t["extra"]))

    # 反例 F：篡改取值（域外）
    tampered2 = json.loads(json.dumps(input_items))
    target2 = next(i for i, x in enumerate(tampered2) if x["node_id"] == "P-02D")
    tampered2[target2]["witness"][1]["value"] = "NOT_A_DOMAIN_VALUE"
    cmp_t2 = compare_multiset(tampered2, recomputed)
    rec_t2 = assess_item(tampered2[target2], target2, ctx_all["P-02D"], shared, ns, mapping["P-02D"])
    add("negative_tampered_out_of_domain", {"detected": True, "domain_violations": ">=1"},
        {"exact": cmp_t2["exact"], "domain_violations": len(rec_t2["witness_recheck"]["domain_violations"])},
        (not cmp_t2["exact"]) and len(rec_t2["witness_recheck"]["domain_violations"]) >= 1)

    # 反例 G：漏一条
    dropped = input_items[:-1]
    cmp_m = compare_multiset(dropped, recomputed)
    add("negative_missing_item", {"detected": True, "missing": ">=1"},
        {"missing": len(cmp_m["missing"]), "extra": len(cmp_m["extra"]), "exact": cmp_m["exact"]},
        (not cmp_m["exact"]) and len(cmp_m["missing"]) >= 1)

    # 反例 H：多一条（复制一条真实反例）
    dup = json.loads(json.dumps(input_items)) + [json.loads(json.dumps(input_items[0]))]
    cmp_e = compare_multiset(dup, recomputed)
    add("negative_extra_item", {"detected": True, "extra": ">=1"},
        {"missing": len(cmp_e["missing"]), "extra": len(cmp_e["extra"]), "exact": cmp_e["exact"]},
        (not cmp_e["exact"]) and len(cmp_e["extra"]) >= 1)

    # 反例 I：错误节点
    wrong = json.loads(json.dumps(input_items))
    idx = next(i for i, x in enumerate(wrong) if x["node_id"] == "P-02")
    wrong[idx]["node_id"] = "P-03"
    cmp_w = compare_multiset(wrong, recomputed)
    rec_w = assess_item(wrong[idx], idx, ctx_all["P-03"], shared, ns, mapping["P-03"])
    add("negative_wrong_node", {"detected": True, "slot_space_exact": False},
        {"exact": cmp_w["exact"], "missing": len(cmp_w["missing"]), "extra": len(cmp_w["extra"]),
         "slot_space_exact": rec_w["witness_recheck"]["slot_space_exact"],
         "old_classification_reproduced": rec_w["integrity"]["old_classification_reproduced"]},
        (not cmp_w["exact"]) and (not rec_w["witness_recheck"]["slot_space_exact"]))

    # 反例 J/K/L：缺字段
    for name, field in (("negative_missing_field_witness", "witness"),
                        ("negative_missing_field_node_id", "node_id"),
                        ("negative_missing_field_proposed_stop", "proposed_stop")):
        broken = json.loads(json.dumps(input_items))
        del broken[0][field]
        problems = schema_validate(broken)
        add(name, {"schema_problems": ">=1"},
            {"schema_problems": len(problems), "first": problems[0] if problems else None},
            len(problems) >= 1)

    # 反例 M：P-05 以输入摘要替代成品摘要必须判否
    p05 = ctx_all["P-05"]
    item05 = {"node_id": "P-05", "witness": [
        {"slot": "PRESENCE|AR-P04", "value": "PRESENT"},
        {"slot": "VALUE|AR-P04|end_sha256", "value": "SECOND_VALUE"},
        {"slot": "VALUE|AR-P05|bound_r9_sha256", "value": "SECOND_VALUE"},
        {"slot": "VALUE|AR-P05|review_result", "value": "R9_REVIEW_NO_BLOCKER_NO_MAJOR"},
        {"slot": "VALUE|AR-P05|reviewer_declared_not_participant", "value": "true"},
    ], "proposed_stop": PART.FALLBACK["P-05"]}
    rec05 = assess_item(item05, -1, p05, shared, ns, mapping["P-05"],
                        {"anchors_established": True, "event_record": overrides06["event_record"]})
    sub_field = next(f for f in rec05["field_mapping"] if f["field"] == "not_input_digest_substituted")
    add("negative_p05_input_digest_substitution",
        {"not_input_digest_substituted": "TRUE_OR_FALSE_BY_CLAUSE", "product_digest_cited": "UNKNOWN",
         "new_edge": "PF-05"},
        {"not_input_digest_substituted": sub_field["decision_value"],
         "product_digest_cited": next(f for f in rec05["field_mapping"]
                                      if f["field"] == "product_digest_cited")["decision_value"],
         "new_edge": rec05["decision"]["new_edge"],
         "counterparts": sub_field["operands"]},
        sub_field["decision_value"] in (TRUE, FALSE)
        and next(f for f in rec05["field_mapping"] if f["field"] == "product_digest_cited")["decision_value"] == UNK
        and rec05["decision"]["new_edge"] == "PF-05")

    # 反例 N：直接把条款引用换成输入侧摘要字段时必须判否
    fake_ctx = dict(p05)
    fake_guards = json.loads(json.dumps(p05["compiled"]))
    for gd in fake_guards:
        for atom in gd.get("guard_atoms") or []:
            if atom.get("kind") in ("field_equal_to_field", "field_differs_from_field") \
                    and atom.get("artifact") == "AR-P05":
                atom["other_artifact"] = "AR-P01"
                atom["other_field"] = "package_sha256"
    fake_ctx["compiled"] = fake_guards
    fake_item = json.loads(json.dumps(item05))
    rec_fake = assess_item(fake_item, -1, fake_ctx, shared, ns, mapping["P-05"],
                           {"anchors_established": True, "event_record": overrides06["event_record"]})
    fake_field = next(f for f in rec_fake["field_mapping"] if f["field"] == "not_input_digest_substituted")
    add("negative_p05_clause_points_at_input_digest",
        {"not_input_digest_substituted": "FALSE"},
        {"not_input_digest_substituted": fake_field["decision_value"], "operands": fake_field["operands"]},
        fake_field["decision_value"] == FALSE)

    # 反例 O：binding_valid 不得为常量
    real_valids = []
    for i, item in enumerate(input_items):
        node_id = item["node_id"]
        rec = assess_item(item, i, ctx_all[node_id], shared, ns, mapping[node_id])
        real_valids.append(rec["binding"]["binding_valid"])
    distinct = sorted(set(real_valids) | {True})
    add("negative_constant_binding_probe",
        {"binding_valid_values": "非单一取值"},
        {"real_true": sum(1 for v in real_valids if v), "real_false": sum(1 for v in real_valids if not v),
         "synthetic_true": rec06["binding"]["binding_valid"], "distinct": distinct},
        len(distinct) >= 2 and rec06["binding"]["binding_valid"] is True)

    return cases


# --------------------------------------------------------------------------- 主流程


def emit(record, required_keys, violations, stream):
    missing = [k for k in required_keys if k not in record]
    if missing:
        violations.append({"record": record.get("record_type"), "index": record.get("index"),
                           "missing_keys": missing})
    stream.write(json.dumps(record, ensure_ascii=False) + "\n")


def emit_stop(raw, input_path, verified, problems, verdict="NO_PASS_SOURCE_IDENTITY_UNVERIFIED"):
    """在执行任何来源代码之前停止，只输出停止汇总。"""
    verified = verified or {}
    summary = {
        "record_type": "summary",
        "input": {"path": str(input_path), "sha256": sha256_file(input_path),
                  "status": raw.get("status"), "revision": raw.get("revision")},
        "sources": {
            "spec": {"path": str(SPEC), "sha256": verified.get("spec_sha")},
            "matrix_source": {"path": str(MATRIX), "sha256": verified.get("matrix_sha"),
                              "expected": verified.get("expected_matrix_sha"),
                              "match": verified.get("expected_matrix_sha") == verified.get("matrix_sha")},
            "model_guards": {"path": str(GUARDS), "sha256": verified.get("guards_sha"),
                             "expected": verified.get("expected_guards_sha"),
                             "match": verified.get("expected_guards_sha") == verified.get("guards_sha"),
                             "cap_removed_in_memory": False},
            "partition": {"path": str(PARTITION), "sha256": verified.get("partition_sha"),
                          "expected": PARTITION_SHA_PIN,
                          "match": verified.get("partition_sha") == PARTITION_SHA_PIN},
            "authoritative_files_ok": verified.get("authoritative_files_ok"),
            "partition_module": str(PARTITION),
        },
        "multiset": {"expected_total": None, "input_total": None, "exact": False,
                      "missing_count": 0, "extra_count": 0, "missing": [], "extra": []},
        "binding": {"counts": {}, "per_item_computed": False, "constant_binding_used": False,
                     "proposed_stop_used_as_proof": False},
        "edges": {},
        "unprovable_semantics": {"per_item_missing": [], "node_level_gaps": []},
        "selftest": {"cases": 0, "passed": 0, "failed": []},
        "verdict": verdict,
        "pass_issued": False,
        "pass_blockers": sorted(set(problems)),
        "problems": problems,
        "record_key_violations": [],
        "stopped_before_exec": True,
        "exit_code": 1,
    }
    sys.stdout.write(json.dumps(summary, ensure_ascii=False) + "\n")
    return 1


def main(argv):
    if len(argv) != 2:
        sys.stderr.write("用法：python3 -B witness_check.py <source-review.json>\n")
        return 2
    input_path = Path(argv[1]).expanduser()
    if not input_path.exists():
        sys.stderr.write("输入不存在：%s\n" % input_path)
        return 2

    violations = []
    problems = []

    try:
        raw = json.loads(input_path.read_bytes().decode("utf-8"))
    except Exception as exc:
        sys.stderr.write("输入不是可读 JSON：%r\n" % (exc,))
        return 1
    gate_problems = validate_input(raw)
    if gate_problems:
        problems.extend(gate_problems)
        sys.stderr.write("输入校验未通过，未执行任何来源代码：\n")
        for p in gate_problems[:20]:
            sys.stderr.write("  - %s\n" % p)
        return emit_stop(raw, input_path, None, problems, "NO_PASS_INPUT_REJECTED")
    items = raw["counterexamples"]

    # 先读同一份字节逐项验 SHA；任一缺失或不符即在 exec 之前停止。
    try:
        verified = read_and_verify(raw.get("revision"))
    except Exception as exc:
        sys.stderr.write("来源读取失败：%r\n" % (exc,))
        return 1
    problems.extend(verified["problems"])
    if verified["stopped"]:
        return emit_stop(raw, input_path, verified, problems)

    try:
        load_partition(verified)
        ctx_all, ns, shared, src_problems = load_sources(verified)
    except SourceIdentityError as exc:
        problems.append(str(exc))
        return emit_stop(raw, input_path, verified, problems)
    except Exception as exc:
        sys.stderr.write("来源装载失败：%r\n" % (exc,))
        return 1
    problems.extend(src_problems)
    if ctx_all is None:
        return emit_stop(raw, input_path, verified, problems)

    try:
        mapping = build_mapping(ctx_all, shared)
    except AssertionError as exc:
        sys.stderr.write("映射表自检失败：%s\n" % exc)
        return 1

    problems.extend(schema_validate(items))
    if len(items) != EXPECTED_COUNTEREXAMPLES:
        problems.append("反例条数为 %d，应为 %d" % (len(items), EXPECTED_COUNTEREXAMPLES))

    recomputed = recompute_counterexamples(ctx_all)
    cmp_result = compare_multiset(items, recomputed)

    out = sys.stdout
    records = []
    for i, item in enumerate(items):
        node_id = item.get("node_id")
        if node_id not in ctx_all:
            problems.append("第 %d 条的节点 %r 不在 R2 的 P 节点中" % (i, node_id))
            continue
        rec = assess_item(item, i, ctx_all[node_id], shared, ns, mapping[node_id])
        key = canonical_key(node_id, item.get("edges"), item["witness"])
        rec["integrity"]["multiset_matched"] = cmp_result["counter"].get(key, 0) > 0 and \
            cmp_result["expected_counter"].get(key, 0) > 0
        if not rec["integrity"]["old_classification_reproduced"]:
            problems.append("第 %d 条的旧分类未能复算重现" % i)
        if item["proposed_stop"] != PART.FALLBACK[node_id]:
            problems.append("第 %d 条 proposed_stop=%s 与独立计算的兜底边 %s 不一致"
                            % (i, item["proposed_stop"], PART.FALLBACK[node_id]))
        if not rec["witness_recheck"]["slot_space_exact"]:
            problems.append("第 %d 条槽位空间与节点不符：缺 %s，多 %s"
                            % (i, rec["witness_recheck"]["missing_slots"],
                               rec["witness_recheck"]["extra_slots"]))
        records.append(rec)
        emit(rec, REQUIRED_ITEM_KEYS, violations, out)
        for f in rec["field_mapping"]:
            miss = [k for k in REQUIRED_FIELD_KEYS if k not in f]
            if miss:
                violations.append({"record": "field_mapping", "index": i, "field": f.get("field"),
                                   "missing_keys": miss})
        for c in rec["binding"]["checks"]:
            miss = [k for k in REQUIRED_CHECK_KEYS if k not in c]
            if miss:
                violations.append({"record": "binding_check", "index": i, "check": c.get("check"),
                                   "missing_keys": miss})

    selftest = run_selftest(items, recomputed, ctx_all, shared, ns, mapping)
    for case in selftest:
        emit(case, REQUIRED_SELFTEST_KEYS, violations, out)

    unprovable = collections.Counter()
    for rec in records:
        for m in rec["missing_semantics"]:
            unprovable[m["item"]] += 1
    node_gaps = collections.Counter()
    for node_id, specs in mapping.items():
        for spec in specs:
            for g in spec.get("gaps") or []:
                node_gaps["%s：%s" % (node_id, g)] += 1

    binding_counts = collections.Counter()
    edge_counts = collections.Counter()
    for rec in records:
        binding_counts["%s:%s" % (rec["input_claim"]["node_id"], rec["binding"]["binding_valid"])] += 1
        edge_counts[rec["decision"]["new_edge"]] += 1

    selftest_ok = all(c["ok"] for c in selftest)
    integrity_ok = not problems and not violations and cmp_result["exact"] and selftest_ok

    summary = {
        "record_type": "summary",
        "input": {"path": str(input_path), "sha256": sha256_file(input_path),
                  "status": raw.get("status"), "revision": raw.get("revision")},
        "sources": {
            "spec": {"path": str(SPEC), "sha256": shared["spec_sha"]},
            "matrix_source": {"path": str(MATRIX), "sha256": shared["matrix_sha"],
                              "expected": shared["expected_matrix_sha"],
                              "match": shared["expected_matrix_sha"] == shared["matrix_sha"]},
            "model_guards": {"path": str(GUARDS), "sha256": shared["guards_sha"],
                             "expected": shared["expected_guards_sha"],
                             "match": shared["expected_guards_sha"] == shared["guards_sha"],
                             "cap_removed_in_memory": True},
            "authoritative_files_ok": shared["authoritative_files_ok"],
            "partition_module": str(HERE / "partition.py"),
        },
        "multiset": {
            "expected_total": cmp_result["expected_total"],
            "input_total": cmp_result["input_total"],
            "exact": cmp_result["exact"],
            "missing_count": len(cmp_result["missing"]),
            "extra_count": len(cmp_result["extra"]),
            "missing": cmp_result["missing"],
            "extra": cmp_result["extra"],
        },
        "binding": {
            "counts": dict(sorted(binding_counts.items())),
            "per_item_computed": True,
            "constant_binding_used": False,
            "proposed_stop_used_as_proof": False,
        },
        "edges": dict(sorted(edge_counts.items())),
        "unprovable_semantics": {
            "per_item_missing": [{"item": k, "count": v} for k, v in sorted(unprovable.items())],
            "node_level_gaps": [{"item": k, "count": v} for k, v in sorted(node_gaps.items())],
        },
        "selftest": {"cases": len(selftest), "passed": sum(1 for c in selftest if c["ok"]),
                     "failed": [c["case"] for c in selftest if not c["ok"]]},
        "verdict": "NO_PASS_UNPROVEN_SEMANTICS" if integrity_ok else "NO_PASS_INTEGRITY_FAILURE",
        "pass_issued": False,
        "pass_blockers": sorted(set(problems))[:50] + sorted(node_gaps)[:50],
        "problems": problems,
        "record_key_violations": violations,
        "exit_code": 0 if integrity_ok else 1,
    }
    emit(summary, REQUIRED_SUMMARY_KEYS, violations, out)
    if violations and summary["exit_code"] == 0:
        return 1
    return summary["exit_code"]


if __name__ == "__main__":
    try:
        _code = main(sys.argv)
    except Exception as exc:  # 任何意外都必须清楚报错，不打印 traceback
        sys.stderr.write("witness_check 运行失败：%s: %s\n" % (type(exc).__name__, exc))
        _code = 1
    raise SystemExit(_code)
