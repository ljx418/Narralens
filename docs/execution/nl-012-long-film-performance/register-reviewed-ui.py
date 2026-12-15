#!/usr/bin/env python3
"""Register the reviewed NL-012 media subset through the real workbench UI.

Adapted from docs/execution/nl-005-full-film-continuation/register-research-media-ui.py
to the current worktree. Everything is explicit: the evidence directory, the
runtime root, the workspace and the batch file are arguments. Nothing is read
from a fixed path that belongs to another seat's run.

The script never starts the Host by itself: it opens an already running,
trusted workbench through the personal launcher and drives the real UI. MAIN
owns the Host and the rights. This script only submits the declarations MAIN
reviewed and approved, and it verifies every answer by bytes, sha256 and
duration before it counts an item as registered.

Nothing here invents a rights state: only entries whose licence is cleared and
noncommercial are eligible, and the approved key list is the only source of
what may be submitted.

Usage:
    python3 docs/execution/nl-012-long-film-performance/register-reviewed-ui.py \
        --evidence <evidence dir> --batch <staged batch json> \
        --approved <approved key list json> --runtime-root <absolute runtime root> \
        --workspace <repository root>
    ... --static-check     # validate the plan only; never touches the Host
"""
from __future__ import annotations

import argparse
import runpy
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
LAUNCHER = "tools/launch-personal-v1.sh"
INVENTORY_PAGE_LIMIT = 64
MAX_INVENTORY_PAGES = 64


# ----------------------------------------------------------------- planning
def load_json(path: Path):
    with path.open("r", encoding="utf-8") as stream:
        return json.load(stream)


def read_evidence(evidence: Path) -> dict:
    """The project id and the workbench entry title come from the evidence dir."""
    bootstrap_path = evidence / "bootstrap-job-terminal.json"
    intake_path = evidence / "research-intake.json"
    for path in (bootstrap_path, intake_path):
        if not path.is_file():
            raise SystemExit(f"missing evidence file: {path}")
    bootstrap = load_json(bootstrap_path)
    intake = load_json(intake_path)
    project = bootstrap.get("project_id")
    title = intake.get("title")
    if not project or not title:
        raise SystemExit("evidence does not carry both the project id and the entry title")
    return {"project_id": project, "title": title,
            "bootstrap": str(bootstrap_path), "intake": str(intake_path)}


def select_batch(batch: dict, approved: dict, evidence: dict) -> tuple:
    """The exact reviewed subset: the approved key list, and nothing else."""
    approved_keys = approved.get("approved_keys")
    if not isinstance(approved_keys, list) or not approved_keys:
        raise SystemExit("the approved key list is empty or malformed")
    # The list may be plain keys, or objects that also carry the reviewed source
    # facts the bytes check is made against.
    approved_facts = {}
    for entry in approved_keys:
        if isinstance(entry, dict):
            approved_facts[entry["key"]] = entry
        elif isinstance(entry, str):
            approved_facts[entry] = {"key": entry}
    if (len(approved_facts) != len(approved_keys) or approved.get("project_id") != evidence["project_id"]
            or batch.get("project_id") != evidence["project_id"]):
        raise SystemExit("the approved key list names a different project")
    staged = {entry["declaration_key"]: entry for entry in batch.get("staged", [])}
    missing = [key for key in approved_facts if key not in staged]
    if missing:
        raise SystemExit(f"approved keys are not in the batch: {missing}")
    selected = []
    refused = []
    for key in approved_facts:
        entry = staged[key]
        if (not entry["staged"] or entry["sha256"] != approved_facts[key].get("sha256")
                or entry["bytes"] != approved_facts[key].get("bytes")
                or Path(entry["flat_name"]).name != entry["flat_name"]
                or Path(approved_facts[key]["path"]).name != entry["flat_name"]):
            raise SystemExit("reviewed source binding differs: " + key)
        entry["approved_fact"] = approved_facts[key]
        license_facts = entry.get("license") or {}
        if license_facts.get("status") != "cleared":
            refused.append({"key": key, "reason": "LICENSE_NOT_CLEARED",
                            "status": license_facts.get("status")})
            continue
        if license_facts.get("commercial_use") is not False:
            refused.append({"key": key, "reason": "COMMERCIAL_USE_NOT_PERMITTED"})
            continue
        if entry.get("rights_state") != "resolved":
            refused.append({"key": key, "reason": "RIGHTS_UNRESOLVED"})
            continue
        if not entry.get("flat_name"):
            refused.append({"key": key, "reason": "NO_FLAT_NAME"})
            continue
        selected.append(entry)
    return selected, refused


def verify_source_bytes(entry: dict) -> None:
    """The local source bytes must still be exactly what was reviewed."""
    fact = entry.get("approved_fact") or {}
    path = Path(fact.get("path") or entry.get("absolute_path") or "")
    if not path.is_file():
        raise SystemExit(f"source bytes are gone for {entry.get('declaration_key')}: {path}")
    import hashlib
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1 << 20), b""):
            digest.update(block)
    expected_sha = fact.get("sha256") or entry.get("declared_sha256")
    expected_bytes = fact.get("bytes", entry.get("bytes"))
    if digest.hexdigest() != expected_sha:
        raise SystemExit(f"source bytes changed for {entry.get('declaration_key')}")
    if path.stat().st_size != expected_bytes:
        raise SystemExit(f"source byte count changed for {entry.get('declaration_key')}")


# ----------------------------------------------------------------- host access
def open_workbench(workspace: Path, runtime_root: Path) -> dict:
    """Open the already running trusted workbench through the personal launcher."""
    if not runtime_root.is_absolute():
        raise SystemExit("the runtime root must be an absolute path")
    launcher = workspace / LAUNCHER
    if not launcher.is_file():
        raise SystemExit(f"the launcher is not in this worktree: {launcher}")
    environment = dict(os.environ)
    environment["NARRALENS_PERSONAL_RUNTIME_ROOT"] = str(runtime_root)
    opened = subprocess.run(["bash", LAUNCHER, "open"], cwd=str(workspace),
                             capture_output=True, text=True, check=True, env=environment)
    entry = json.loads(opened.stdout)
    if not entry.get("url"):
        raise SystemExit("the launcher returned no workbench entry url")
    return entry


def verify_origin(entry: dict, expected_origin: str) -> str:
    origin = urllib.parse.urlsplit(entry["url"]).netloc
    expected = urllib.parse.urlsplit(expected_origin).netloc
    if origin != expected:
        raise SystemExit(f"the workbench origin {origin} is not the expected {expected}")
    return origin


def read_inventory(origin: str, token: str, project: str) -> list:
    """The real inventory, page by page, with robust pagination."""
    items = []
    cursor = None
    for _ in range(MAX_INVENTORY_PAGES):
        query = {"limit": str(INVENTORY_PAGE_LIMIT)}
        if cursor:
            query["cursor"] = cursor
        url = f"{origin}/api/ui/v1/projects/{project}/asset-inventory?" + urllib.parse.urlencode(query)
        request = urllib.request.Request(url, headers={"Origin": origin,
                                                       "Authorization": "Bearer " + token})
        with urllib.request.urlopen(request, timeout=20) as response:
            page = json.load(response)
        if page.get("project_id") != project:
            raise SystemExit("the inventory page names a different project")
        items.extend(page["items"])
        cursor = page["cursor_next"]
        if not cursor:
            return items
    raise SystemExit("the inventory pagination did not terminate")


def register(evidence, workspace, runtime_root, expected_origin, connection_path, selected, facts):
    from playwright.sync_api import sync_playwright
    if connection_path.resolve() != runtime_root.resolve() / "connection.json":
        raise SystemExit("connection outside current runtime")
    connection = load_json(connection_path)
    origin = connection["origin"]
    if origin != expected_origin or not origin.startswith("http://127.0.0.1:"):
        raise SystemExit("unexpected runtime")
    project = facts["project_id"]
    inventory = read_inventory(origin, connection["token"], project)
    reconcile = runpy.run_path(str(HERE / "prepare-registration-batch.py"))["reconcile"]
    checked = reconcile(selected, [dict(x, project_id=project) for x in inventory], project)
    todo, skipped = [], []
    for item, check in zip(selected, checked, strict=True):
        key = item["declaration_key"]
        if check["verdict"] == "MATCHED":
            skipped.append(key)
        elif check["verdict"] == "MISSING_FROM_INVENTORY" and not any(evidence.glob("registration-"+key+".*")):
            todo.append(item)
        else:
            raise SystemExit("reconcile before retry: "+key)
    if not todo:
        return {"receipts": [], "skipped": skipped, "browser_closed": True}
    selected = todo
    entry = open_workbench(workspace, runtime_root)
    verify_origin(entry, expected_origin)
    receipts = []
    browser = None
    with sync_playwright() as playwright:
        try:
            browser = playwright.chromium.launch(
                headless=True,
                executable_path="/home/administrator/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome",
                args=["--mute-audio", "--disable-dev-shm-usage", "--renderer-process-limit=1"])
            page = browser.new_page(viewport={"width": 1440, "height": 1100})
            page.goto(entry["url"])
            row = page.locator(".nl-owned-entry-row").filter(has_text=facts["title"])
            row.wait_for(state="visible", timeout=30000)
            row.get_by_role("button", name="进入原生剪辑", exact=False).click()
            panel = page.locator(".nl-local-assets")
            panel.wait_for(state="visible", timeout=45000)
            for item in selected:
                verify_source_bytes(item)
                candidate = panel.locator(".nl-local-assets-candidate").filter(
                    has_text=item["flat_name"])
                for _ in range(16):
                    if candidate.count():
                        break
                    more = panel.get_by_role("button", name="加载更多候选", exact=True)
                    if not more.count():
                        raise SystemExit("the Host did not list " + item["flat_name"])
                    with page.expect_response(
                            lambda r: r.request.method == "POST"
                            and r.url.endswith("/narralens/api/ui/call")
                            and json.loads(r.request.post_data or "{}").get("operation")
                            == "local-source-files.read", timeout=30000):
                        more.click()
                    if candidate.count():
                        candidate.wait_for(state="attached", timeout=1000)
                    else:
                        page.wait_for_timeout(100)
                candidate.wait_for(state="visible", timeout=15000)
                candidate.get_by_role("radio").check()
                panel.locator("#nl-local-asset-source-kind").select_option(item["source"]["kind"])
                panel.locator("#nl-local-asset-source-label").fill(item["source"]["label"])
                panel.locator("#nl-local-asset-source-uri").fill(item["source"].get("uri") or "")
                panel.locator("#nl-local-asset-license-status").select_option(
                    item["license"]["status"])
                panel.locator("#nl-local-asset-license-label").fill(item["license"]["label"])
                panel.get_by_role("checkbox", name="可用于商业用途", exact=False).set_checked(False)
                panel.locator("#nl-local-asset-recording-origin").select_option(
                    item.get("recording_origin") or "")
                (evidence / ("registration-" + item["declaration_key"] + ".attempt")).touch(exist_ok=False)
                with page.expect_response(
                        lambda r: r.request.method == "POST"
                        and r.url.endswith("/narralens/api/ui/call")
                        and json.loads(r.request.post_data or "{}").get("operation")
                        == "local-assets.import", timeout=90000) as awaited:
                    panel.get_by_role("button", name="登记并声明此素材", exact=True).click()
                response = awaited.value
                body = response.json()
                record = {"key": item["declaration_key"], "flat_name": item["flat_name"],
                          "http_status": response.status,
                          "request": json.loads(response.request.post_data or "{}"),
                          "response": body,
                          "operator": "Agent-assisted actual UI under the six-chapter local "
                                      "review goal; not a human quality signature"}
                (evidence / ("registration-" + item["declaration_key"] + ".json")).write_text(
                    json.dumps(record, ensure_ascii=False, indent=2) + "\n")
                receipts.append(record)
                if response.status != 200:
                    # A failed or uncertain answer is never retried automatically.
                    raise SystemExit(f"the Host refused {item['declaration_key']}: {response.status}")
                if body.get("sha256") != item["declared_sha256"] \
                        or body.get("bytes") != item["bytes"] \
                        or (body.get("media") or {}).get("duration_frames") != item["duration_frames"]:
                    raise SystemExit(f"the answer for {item['declaration_key']} does not match "
                                     "the reviewed bytes, sha256 or duration")
                if (record["request"]["input"]["project_id"] != project or
                        reconcile([item], [dict(body,project_id=project)], project)[0]["verdict"] != "MATCHED"):
                    raise SystemExit("registration metadata mismatch")
                print("REGISTERED", item["declaration_key"], body.get("asset_id"), flush=True)
                panel.get_by_role("button", name="登记并声明此素材", exact=True).wait_for(
                    state="visible", timeout=30000)
                page.wait_for_function("!document.querySelector('#nl-local-asset-source-kind').disabled")
        finally:
            if browser is not None:
                browser.close()
    return {"receipts": receipts, "skipped": skipped, "browser_closed": True}


# ----------------------------------------------------------------- static check
def static_check(evidence: Path, batch: dict, approved: dict, connection_path: Path) -> dict:
    facts = read_evidence(evidence)
    selected, refused = select_batch(batch, approved, facts)
    problems = []
    if not connection_path.is_file():
        problems.append({"code": "CONNECTION_FILE_MISSING", "path": str(connection_path)})
    for entry in selected:
        try:
            verify_source_bytes(entry)
        except SystemExit as failure:
            problems.append({"code": "SOURCE_BYTES_UNVERIFIED", "key": entry["declaration_key"],
                             "detail": str(failure)})
    return {"project_id": facts["project_id"], "title": facts["title"],
            "approved": len(approved.get("approved_keys", [])),
            "selected": len(selected), "refused": refused,
            "skipped_already_registered": 0, "problems": problems,
            "host_touched": False}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--evidence", type=Path, required=True)
    parser.add_argument("--batch", type=Path, required=True)
    parser.add_argument("--approved", type=Path, required=True)
    parser.add_argument("--runtime-root", type=Path, required=True)
    parser.add_argument("--workspace", type=Path, required=True)
    parser.add_argument("--connection", type=Path, required=True)
    parser.add_argument("--expected-origin", default="")
    parser.add_argument("--static-check", action="store_true",
                        help="validate the plan only; never opens the Host")
    args = parser.parse_args()

    evidence = args.evidence.expanduser().resolve()
    batch = load_json(args.batch)
    approved = load_json(args.approved)

    if args.static_check:
        print(json.dumps(static_check(evidence, batch, approved, args.connection),
                         ensure_ascii=False, indent=1))
        return 0

    facts = read_evidence(evidence)
    selected, refused = select_batch(batch, approved, facts)
    for entry in selected:
        verify_source_bytes(entry)
    if not selected:
        raise SystemExit("nothing is approved for registration")
    connection = load_json(args.connection)
    origin = args.expected_origin or connection["origin"]
    if refused:
        raise SystemExit("unapproved licence in selected subset")
    result = register(evidence, args.workspace.resolve(), args.runtime_root, origin,
                      args.connection, selected, facts)
    (evidence / "registration-batch-result.json").write_text(json.dumps({
        "status": "REVIEWED_SUBSET_REGISTERED_OR_RECONCILED",
        "project_id": facts["project_id"],
        "approved": len(approved.get("approved_keys", [])),
        "refused": refused, "skipped": result["skipped"],
        "registered": len(result["receipts"]),
        "browser_closed": result["browser_closed"],
        "human_acceptance": False,
    }, ensure_ascii=False, indent=2) + "\n")
    print("REGISTRATION_FINISHED", len(result["receipts"]), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
