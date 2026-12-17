#!/usr/bin/env python3
"""NL-013 离线判定模型（仅规范层）：P-01..P-06、P-02D 与 W-01..W-08。
三值 = True / False / UNKNOWN；缺键、多键、非布尔、冲突一律安全拒绝。
本文件不签发授权、不写文件、不推断真实运行；selftest() 只证明模型自洽。
"""
import itertools
import json

MODEL_ONLY = True


class _Unknown:
    __slots__ = ()

    def __repr__(self):
        return "UNKNOWN"


UNKNOWN = _Unknown()

_W5 = ("prereq_complete", "digest_consistent", "subject_scope_match",
       "timing_valid", "row_result_established")
RULES = {
    "P-01": tuple("input_%02d_match" % i for i in range(1, 11)) + (
        "matrix_a_complete", "matrix_b_complete", "matrix_c_complete",
        "package_digest_match"),
    "P-02": ("same_package_audit", "audit_pass", "audit_not_pass"),
    "P-02D": ("written_return_for_repair",),
    "P-03": ("same_package_audit", "audit_pass", "written_issue_r9", "bound_hold"),
    "P-04": ("protected_input_digest_unchanged", "write_set_verified",
             "product_digest_verified"),
    "P-05": ("non_participant", "product_digest_cited",
             "not_input_digest_substituted", "no_blocking_finding",
             "no_major_defect"),
    "P-06": ("written_r9_accepted", "written_r9_returned"),
}
RULES.update({("W-%02d" % i): tuple("W%02d_%s" % (i, f) for f in _W5)
              for i in range(1, 9)})

FALLBACK = {"P-01": "PF-01", "P-02": "PF-02M", "P-02D": "PF-02D",
            "P-03": "PF-03M", "P-04": "PF-04", "P-05": "PF-05", "P-06": "PF-06"}
FALLBACK.update({("W-%02d" % i): "NL013-W-F%02d" % i for i in range(1, 9)})
SUCCESS = {"P-01": "PE-01", "P-02D": "PE-02D", "P-04": "PE-04", "P-05": "PE-05"}
_BRANCHED = ("P-02", "P-03", "P-06")
W_TARGETS = {("NL013-W-S%02d" % i): "W-%02d" % (i + 1) for i in range(1, 8)}
W_TARGETS.update({"NL013-W-S08": "W-END"})
W_TARGETS.update({("NL013-W-F%02d" % i): "W-STOP" for i in range(1, 9)})


def decide(node, evidence, *, binding_valid=None):
    """返回唯一边字符串；任何不确定或不合法输入都落到该节点的兜底边。"""
    if node not in RULES:
        raise KeyError("unknown node: %r" % (node,))
    fields, fb = RULES[node], FALLBACK[node]
    # D-07 上游完成逐项绑定核对后才可传 True。
    if node.startswith("P-") and binding_valid is not True:
        return fb
    if type(evidence) is not dict or len(evidence) != len(fields):
        return fb  # 非映射 / 多键 / 缺键
    branched, vals = node in _BRANCHED, []
    for f in fields:
        if f not in evidence:
            return fb
        v = evidence[f]
        if v is not True and v is not False:
            return fb  # UNKNOWN、None、1、"true" 等一律拒绝
        if not branched and v is not True:
            return fb
        vals.append(v)
    if not branched:
        return ("NL013-W-S" + node[2:]) if node[0] == "W" else SUCCESS[node]
    if node == "P-02":
        s, p, n = vals
        return "PE-02" if (s and p and not n) else ("PF-02N" if (s and n and not p) else fb)
    if node == "P-03":
        s, p, i, h = vals
        if not (s and p):
            return fb
        return "PE-03" if (i and not h) else ("PF-03H" if (h and not i) else fb)
    a, r = vals
    return "PE-06:R9_ACCEPTED" if (a and not r) else ("PE-06:R9_RETURNED" if (r and not a) else fb)


def _oracle(node, vals):
    """独立参考实现：按 RULES 顺序的三值列表 -> 期望边。"""
    fb = FALLBACK[node]
    if node == "P-02":
        return "PE-02" if vals == [True, True, False] else ("PF-02N" if vals == [True, False, True] else fb)
    if node == "P-03":
        return "PE-03" if vals == [True, True, True, False] else ("PF-03H" if vals == [True, True, False, True] else fb)
    if node == "P-06":
        return "PE-06:R9_ACCEPTED" if vals == [True, False] else ("PE-06:R9_RETURNED" if vals == [False, True] else fb)
    if any(v is not True for v in vals):
        return fb
    return ("NL013-W-S" + node[2:]) if node[0] == "W" else SUCCESS[node]


def selftest():
    """流式穷举每个节点的全部三值组合并加反例；只累加计数，不驻留记录。"""
    rep = {"model_only": MODEL_ONLY, "nodes": {}, "counterexamples": 0, "failures": 0}
    tri = (True, False, UNKNOWN)
    for node, fields in RULES.items():
        counts, bad, n = {}, 0, 0
        for combo in itertools.product(tri, repeat=len(fields)):
            n += 1
            ev = dict(zip(fields, combo))
            if node.startswith("P-") and any(
                decide(node, ev, binding_valid=v) != FALLBACK[node] for v in (False, UNKNOWN)
            ):
                bad += 1
            got, exp = decide(node, ev, binding_valid=True), _oracle(node, list(combo))
            counts[got] = counts.get(got, 0) + 1
            bad += got != exp
        rep["nodes"][node] = {"fields": len(fields), "combos": n, "edges": counts, "mismatches": bad}
        rep["failures"] += bad
    once = {"P-01": "PE-01", "P-02": "PE-02", "P-02D": "PE-02D", "P-03": "PE-03",
            "P-04": "PE-04", "P-05": "PE-05", "P-06": "PE-06:R9_ACCEPTED"}
    once.update({("W-%02d" % i): "NL013-W-S%02d" % i for i in range(1, 9)})
    second = {"P-02": "PF-02N", "P-03": "PF-03H", "P-06": "PE-06:R9_RETURNED"}
    for node in RULES:
        edges = rep["nodes"][node]["edges"]
        for edge in (once[node], second.get(node)):
            if edge and edges.get(edge, 0) != 1:
                rep["failures"] += 1
    ce = []
    for node, fields in RULES.items():
        base = dict.fromkeys(fields, True)
        if node in _BRANCHED:
            base[fields[-1]] = False
        for f in fields:  # 逐字段证伪：十个输入、输入/成品摘要等不可互相约简
            for bad_v in (UNKNOWN, 1, 0, "true", None, []):
                ce.append((node, dict(base, **{f: bad_v}), FALLBACK[node]))
        ce.append((node, {k: v for k, v in base.items() if k != fields[0]}, FALLBACK[node]))
        ce.append((node, dict(base, extra_key=True), FALLBACK[node]))
        ce.append((node, list(base.items()), FALLBACK[node]))
        ce.append((node, None, FALLBACK[node]))
    ce += [("P-02", dict.fromkeys(RULES["P-02"], True), "PF-02M"),
           ("P-03", dict.fromkeys(RULES["P-03"], True), "PF-03M"),
           ("P-06", dict.fromkeys(RULES["P-06"], True), "PF-06"),
           ("P-01", dict.fromkeys(RULES["P-01"], True), "PE-01")]
    for node, ev, exp in ce:
        rep["counterexamples"] += 1
        if decide(node, ev, binding_valid=True) != exp:
            rep["failures"] += 1
            if len(rep.setdefault("bad_examples", [])) < 5:
                rep["bad_examples"].append([node, repr(ev)])
    rep["total_combos"] = sum(v["combos"] for v in rep["nodes"].values())
    rep["ok"] = rep["failures"] == 0
    return rep


if __name__ == "__main__":
    result = selftest()
    print(json.dumps(result, ensure_ascii=False, sort_keys=True))
    raise SystemExit(0 if result["ok"] else 1)
