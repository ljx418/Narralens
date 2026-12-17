#!/usr/bin/env python3
"""NL-013 · S-01/S-06/S-08 离线追溯检查（只读、确定性、仅 stdout，不运行上游脚本）。

用法：python3 -B docs/execution/nl-013-six-chapter/matrix_trace.py
只读范围：R2 冻结目录 SHA256SUMS.txt、manifest.json、 matrix-source.json、schema/matrix-source.schema.json、
control/NL013_B2_MATRIX_MODEL_REBUILD_TICKET_MAIN_R3.md，以及
docs/process/NL013_SOURCE_REVISION.md。不写文件、不联网、不触碰 Host/媒体。
复用现有校验：jsonschema Draft7Validator + 冻结 schema 文件；不重建旧表。
未知一律不记 PASS：任一门有未证项即 NOT_PROVEN，有违规即 FAIL。
退出码：0=三门全 PASS；1=存在 FAIL 或 NOT_PROVEN；2=缺依赖或来源不可读。
"""
import collections, copy, hashlib, json, re, sys
from pathlib import Path

try:
    import jsonschema
except ImportError as exc:  # 明报缺依赖，不安装
    sys.stderr.write("缺依赖 jsonschema（%s）；不安装依赖，未执行任何检查\n" % exc)
    raise SystemExit(2)

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
SPEC = BASE.parent / "process/NL013_SOURCE_REVISION.md"
R2 = BASE / "nl-014-consolidated-acceptance/NL013_MATRIX_FULL_REBUILD_CANDIDATE_R1_20261213_R2"
SRC, SCHEMA = R2 / "matrix-source.json", R2 / "schema/matrix-source.schema.json"
TICKET_REL = "control/NL013_B2_MATRIX_MODEL_REBUILD_TICKET_MAIN_R3.md"
TICKET = R2 / TICKET_REL
SCHEMA_REL = "schema/matrix-source.schema.json"
ID_CLASSES = (("nodes", "node_id"), ("edges", "edge_id"), ("artifacts", "artifact_id"),
              ("authorities", "authority_id"), ("events", "event_id"),
              ("claims", "claim_id"), ("commands", "command_id"))
DIRECT = ("KNOWN", "DIRECT")
PATH_RE = re.compile(r"[A-Za-z0-9_./-]+\.(?:txt|log|json|jsonl|md)")
ISO_RE = re.compile(r"\d{4}-\d{2}-\d{2}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def cmp(declared, got):
    return None if declared is None else declared == got


def gate(violations, unproven):
    if violations:
        return "FAIL"
    return "NOT_PROVEN" if unproven else "PASS"


def scan(doc, schema):
    """对一份候选文档跑 S-01/S-06/S-08 的全部可机检项。"""
    validator = jsonschema.Draft7Validator(schema, format_checker=jsonschema.Draft7Validator.FORMAT_CHECKER)
    errs = sorted(validator.iter_errors(doc),
                  key=lambda e: ("/".join(map(str, e.absolute_path)), e.validator, e.message))
    schema_errors = [{"path": "/".join(map(str, e.absolute_path)) or "<root>",
                      "validator": e.validator, "message": e.message[:240]} for e in errs]
    fmts = sorted(set(re.findall(r'"format": "([A-Za-z0-9_-]+)"', json.dumps(schema, ensure_ascii=False))))
    unchecked = [f for f in fmts if f not in validator.format_checker.checkers]

    sets, dup_ids = {}, []
    for coll, fld in ID_CLASSES:
        ids = [x.get(fld) for x in doc.get(coll, [])]
        sets[coll] = set(ids)
        dup_ids += [{"collection": coll, "id": k, "count": v}
                    for k, v in sorted(collections.Counter(ids).items()) if v > 1]
    names = [c for c, _ in ID_CLASSES]
    cross_ids = [{"id": x, "collections": [names[i], names[j]]}
                 for i in range(len(names)) for j in range(i + 1, len(names))
                 for x in sorted(sets[names[i]] & sets[names[j]])]

    cmd_violations, triples, triple_paths = [], {}, 0
    for c in doc.get("commands", []):
        cid, t = c.get("command_id"), c.get("evidence_triple")
        if not isinstance(t, dict) or sorted(t) != ["command", "exit_code", "output"]:
            cmd_violations.append({"command_id": cid, "problem": "evidence_triple 不是 command/exit_code/output 三联"})
            continue
        key = json.dumps(t, sort_keys=True, ensure_ascii=False)
        if key in triples:
            cmd_violations.append({"command_id": cid, "problem": "与 %s 共用同一证据三联" % triples[key]})
        triples[key] = cid
        triple_paths += sum(1 for v in t.values() if isinstance(v, str) and PATH_RE.search(v))

    gaps, conflicts = [], []
    for a in doc.get("authorities", []):
        aid = a.get("authority_id")
        for k in ("action_time", "effective_time", "expiry_time"):
            t = a.get(k) or {}
            if t.get("status") not in DIRECT:
                gaps.append({"kind": "authority_time", "id": aid, "field": k, "status": t.get("status")})
            elif not t.get("value"):
                conflicts.append({"kind": "authority_time", "id": aid, "field": k, "problem": "声明已知但无时间值"})
        ev = a.get("evidence")
        if not (isinstance(ev, str) and ISO_RE.search(ev)):
            gaps.append({"kind": "authority_direct_evidence", "id": aid, "field": "evidence",
                         "status": "证据文本无直接时间戳"})
    for coll, idf in (("events", "event_id"), ("state_transitions", "transition_id")):
        for x in doc.get(coll, []):
            t = x.get("time") or {}
            if t.get("time_status") not in DIRECT:
                gaps.append({"kind": coll + "_time", "id": x.get(idf), "field": "time",
                             "status": t.get("time_status")})
            elif not (t.get("timestamp") or t.get("timestamp_iso")):
                conflicts.append({"kind": coll + "_time", "id": x.get(idf), "field": "time",
                                  "problem": "声明已知但无时间戳"})
    for e in doc.get("events", []):
        p = e.get("predecessor_raw")
        if isinstance(p, str) and re.search(r"[前后]", p) and (e.get("time") or {}).get("time_status") not in DIRECT:
            gaps.append({"kind": "ordering_assertion_without_direct_time", "id": e.get("event_id"),
                         "field": "predecessor_raw", "status": "来源叙述含先后断言但无直接时间证据"})
    return {"schema_errors": schema_errors, "unchecked_formats": unchecked, "dup_ids": dup_ids,
            "cross_ids": cross_ids, "cmd_violations": cmd_violations, "triple_paths": triple_paths,
            "time_gaps": gaps, "time_conflicts": conflicts}


def check_sources(src, schema, ticket, spec, doc):
    sums = (R2 / "SHA256SUMS.txt").read_bytes()
    if sha(sums) != "94a8e40cf57ffce337474365042c1919f29dbffd8aa71952af4298083792657f":
        raise ValueError("R2 清单变动")
    declared = dict(line.split("  ", 1)[::-1] for line in sums.decode().splitlines())
    manifest = (R2 / "manifest.json").read_bytes()
    for name, raw in (("matrix-source.json", src), (SCHEMA_REL, schema), (TICKET_REL, ticket), ("manifest.json", manifest)):
        if declared[name] != sha(raw):
            raise ValueError(name + " 与清单不符")
    receipts = json.loads(manifest)["receipts"]
    if not all(r["argv"][2].startswith("validation/") for r in receipts):
        raise ValueError("回执类别变化")
    m = re.search(r"旧矩阵来源 SHA-256 为 `([0-9a-f]{64})`", spec.decode("utf-8"))
    exp_src = m.group(1) if m else None
    out = {
        "matrix_source": {"sha256": sha(src), "declared": exp_src, "match": bool(exp_src) and exp_src == sha(src)},
        "schema": {"sha256": sha(schema), "declared": declared.get(SCHEMA_REL),
                   "match": cmp(declared.get(SCHEMA_REL), sha(schema))},
        "ticket": {"sha256": sha(ticket), "declared": declared.get(TICKET_REL),
                   "match": cmp(declared.get(TICKET_REL), sha(ticket))},
        "revision_doc": {"sha256": sha(spec), "declared": None, "match": None},
    }
    out.update(validation_receipts=len(receipts), manifest=sha(manifest), inventory=sha(sums))
    out["files_out_of_scope"] = sorted(p for p in declared if p not in (TICKET_REL, SCHEMA_REL, "manifest.json", "matrix-source.json"))
    return out


def selftest(doc, schema):
    """内存反例：每例都必须被对应检查抓到。"""
    cases = []

    def run(name, mutate, probe, expect):
        d = copy.deepcopy(doc)
        mutate(d)
        got = probe(scan(d, schema))
        cases.append({"case": name, "expected": expect, "observed": got, "ok": got == expect})

    base = scan(doc, schema)
    cases.append({"case": "positive_frozen_candidate", "expected": "no_violation",
                  "observed": "no_violation" if not (base["schema_errors"] or base["dup_ids"] or base["cross_ids"]
                                                     or base["cmd_violations"] or base["time_conflicts"]) else "violation",
                  "ok": not (base["schema_errors"] or base["dup_ids"] or base["cross_ids"]
                             or base["cmd_violations"] or base["time_conflicts"])})
    run("duplicate_node_id", lambda d: d["nodes"].append(copy.deepcopy(d["nodes"][0])),
        lambda s: bool(s["dup_ids"]), True)
    run("cross_class_id", lambda d: d["edges"][0].__setitem__("edge_id", d["nodes"][0]["node_id"]),
        lambda s: bool(s["cross_ids"]), True)
    run("unknown_top_level_key", lambda d: d.__setitem__("__unknown__", 1),
        lambda s: bool(s["schema_errors"]), True)
    run("illegal_type", lambda d: d.__setitem__("candidate_id", 123),
        lambda s: bool(s["schema_errors"]), True)
    run("missing_required_key", lambda d: d.pop("schema_version"),
        lambda s: bool(s["schema_errors"]), True)
    run("authority_known_without_value",
        lambda d: d["authorities"][0].__setitem__("action_time", {"status": "KNOWN", "value": None}),
        lambda s: any(c["kind"] == "authority_time" for c in s["time_conflicts"]), True)
    run("event_known_without_timestamp",
        lambda d: d["events"][0]["time"].update({"time_status": "KNOWN", "timestamp": None, "timestamp_iso": None}),
        lambda s: any(c["kind"] == "events_time" for c in s["time_conflicts"]), True)
    run("shared_command_evidence_triple",
        lambda d: d["commands"][1].__setitem__("evidence_triple", copy.deepcopy(d["commands"][0]["evidence_triple"])),
        lambda s: bool(s["cmd_violations"]), True)
    return cases


def main():
    try:
        src, schema, ticket, spec = (p.read_bytes() for p in (SRC, SCHEMA, TICKET, SPEC))
        doc, sch = json.loads(src.decode("utf-8")), json.loads(schema.decode("utf-8"))
    except Exception as exc:
        sys.stderr.write("来源不可读：%s: %s\n" % (type(exc).__name__, exc))
        return 2

    sources = check_sources(src, schema, ticket, spec, doc)
    res = scan(doc, sch)

    s01_v = res["schema_errors"] + res["dup_ids"]
    s01_u = []
    if res["unchecked_formats"]:
        s01_u.append("schema 使用了本校验器无法检查的 format：%s" % res["unchecked_formats"])
    if not sources["matrix_source"]["match"]:
        s01_v = s01_v + [{"path": "matrix-source.json", "problem": "摘要与来源修订声明不符或未声明"}]

    s06_v = res["dup_ids"] + res["cross_ids"] + res["cmd_violations"]
    s06_u = ["候选没有 evidence ID 集合，S-06 的 evidence ID 唯一性无对象可核",
             "证据三联是 command/exit_code/output 的来源原文（layer=RAW_SOURCE_OCCURRENCE），"
             "manifest.json 仅收录 validation 脚本回执，无法证明业务命令三联路径唯一"]

    s08_v = res["time_conflicts"]
    s08_u = ["%d 项时间缺直接提交/事件/时间戳证据，保持 UNKNOWN，不得推断先后" % len(res["time_gaps"])] \
        if res["time_gaps"] else []

    report = {
        "tool": "matrix_trace.py",
        "scope": {"read_only": [str(SRC), str(SCHEMA), str(TICKET), str(SPEC), str(R2/"SHA256SUMS.txt"), str(R2/"manifest.json")],
                  "upstream_scripts_run": False, "old_tables_rebuilt": False},
        "sources": sources,
        "S-01": {"verdict": gate(s01_v, s01_u), "schema_error_count": len(res["schema_errors"]),
                 "schema_errors": res["schema_errors"][:50], "duplicate_ids": res["dup_ids"],
                 "unchecked_formats": res["unchecked_formats"], "unproven": s01_u},
        "S-06": {"verdict": gate(s06_v, s06_u), "duplicate_ids": res["dup_ids"],
                 "cross_class_ids": res["cross_ids"], "command_violations": res["cmd_violations"],
                 "command_text_path_like_values": res["triple_paths"], "unproven": s06_u},
        "S-08": {"verdict": gate(s08_v, s08_u), "time_gap_count": len(res["time_gaps"]),
                 "time_gaps": res["time_gaps"], "time_conflicts": res["time_conflicts"], "unproven": s08_u},
        "conflicting_ids": res["dup_ids"] + res["cross_ids"],
        "selftest": {"cases": 0, "detail": []},
    }
    cases = selftest(doc, sch)
    report["selftest"] = {"cases": len(cases), "detail": cases,
                           "ok": all(c["ok"] for c in cases)}
    report["verdict"] = "NOT_PASS"
    report["pass_issued"] = False
    report["exit_code"] = 0 if all(report[g]["verdict"] == "PASS" for g in ("S-01", "S-06", "S-08")) \
        and report["selftest"]["ok"] else 1
    sys.stdout.write(json.dumps(report, ensure_ascii=False, sort_keys=True, indent=2) + "\n")
    return report["exit_code"]


if __name__ == "__main__":
    try:
        _code = main()
    except Exception as exc:  # 清楚报错，不打印 traceback
        sys.stderr.write("matrix_trace 运行失败：%s: %s\n" % (type(exc).__name__, exc))
        _code = 1
    raise SystemExit(_code)
