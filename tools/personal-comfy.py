"""Personal V1 local Comfy transport. Prepares candidates, never edits a film.

Run with the Windows Python when the shared service is on Windows loopback.
submit is deliberately non-repeating; collect resumes the SAME prompt id.
"""
import argparse
import hashlib
import json
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        raise ValueError("Comfy redirects are not allowed")


def save(path, value):
    with path.open("x", encoding="utf-8") as output:
        json.dump(value, output, ensure_ascii=False, indent=2)
        output.write("\n")


class LocalComfy:
    def __init__(self, origin):
        parsed = urllib.parse.urlsplit(origin)
        if (parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "::1")
                or parsed.username or parsed.password or parsed.path not in ("", "/")
                or parsed.query or parsed.fragment):
            raise ValueError("Comfy must be an explicit local HTTP origin")
        self.origin = origin.rstrip("/")
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def request(self, path, value=None):
        data = None if value is None else json.dumps(value).encode("utf-8")
        request = urllib.request.Request(self.origin + path, data=data,
                                        headers={"Content-Type": "application/json"})
        # Redirects must not turn a local template into an external transfer.
        response = self.opener.open(request, timeout=30)
        with response:
            if urllib.parse.urlsplit(response.url).netloc != urllib.parse.urlsplit(self.origin).netloc:
                raise ValueError("Comfy redirect left the selected service")
            return json.load(response)

    def submit(self, graph_path, attempt):
        if attempt.exists():
            raise ValueError("Existing attempt: collect it; never blindly resubmit")
        graph = json.loads(graph_path.read_text(encoding="utf-8"))
        graph = graph.get("prompt", graph)
        if not isinstance(graph, dict) or not graph:
            raise ValueError("An API workflow graph is required")
        queue = self.request("/queue")
        if queue.get("queue_running") or queue.get("queue_pending"):
            return {"state": "busy", "submitted": False}
        # Large installations can have thousands of expensive node schemas. Ask
        # only for the actual graph classes; no timeout increase or global scan.
        classes = set()
        for node in graph.values():
            if not isinstance(node, dict) or not isinstance(node.get("class_type"), str):
                raise ValueError("Invalid workflow node")
            classes.add(node["class_type"])
        schema = {}
        for class_type in sorted(classes):
            schema.update(self.request("/object_info/" + urllib.parse.quote(class_type, safe="")))
        for node in graph.values():
            if not isinstance(node, dict) or node.get("class_type") not in schema:
                raise ValueError("Workflow uses an unavailable local node")
            name = node["class_type"]
            # Built-in partner/API nodes advertise their API status. A saved
            # workflow is not authorization for a paid cloud provider.
            if schema[name].get("api_node") or schema[name].get("is_api_node"):
                raise ValueError("Personal local template may not call a partner API")
        attempt.mkdir(parents=False)
        save(attempt / "request.json", {"origin": self.origin, "prompt": graph,
                                        "workflow_sha256": hashlib.sha256(graph_path.read_bytes()).hexdigest()})
        save(attempt / "submission-intent.json", {"state": "submitting", "automatic_retry": False})
        try:
            result = self.request("/prompt", {"prompt": graph})
            if not isinstance(result.get("prompt_id"), str) or not result["prompt_id"]:
                raise ValueError("Comfy returned no prompt id")
            save(attempt / "submission.json", {"origin": self.origin, **result})
            return {"state": "submitted", "prompt_id": result["prompt_id"], "attempt": str(attempt)}
        except Exception as error:
            # Submission may have reached the server. Do not repeat the POST.
            save(attempt / "submission-unknown.json", {"state": "unknown", "error_type": type(error).__name__, "automatic_retry": False})
            raise

    def collect(self, attempt):
        submission = json.loads((attempt / "submission.json").read_text(encoding="utf-8"))
        if submission["origin"] != self.origin:
            raise ValueError("Collection must use the original local service")
        prompt_id = submission["prompt_id"]
        history = self.request("/history/" + urllib.parse.quote(prompt_id, safe=""))
        row = history.get(prompt_id)
        if row is None:
            return {"state": "pending", "prompt_id": prompt_id}
        status = row.get("status", {})
        if status.get("status_str") == "error":
            path = attempt / "failed-history.json"
            if not path.exists():
                save(path, row)
            return {"state": "failed", "prompt_id": prompt_id, "usable_asset": False}
        if status.get("completed") is not True:
            return {"state": "pending", "prompt_id": prompt_id}
        path = attempt / "completed-history.json"
        if not path.exists():
            save(path, row)
        # Only server references are returned here. The asset importer must
        # download, probe and register the actual files before native assembly.
        return {"state": "completed", "prompt_id": prompt_id, "outputs": row.get("outputs", {})}

    def download(self, attempt, node_id, index=0):
        """Retrieve only an output of this completed prompt. Still a candidate,
        not a registered asset or an adopted edit."""
        submission = json.loads((attempt / "submission.json").read_text(encoding="utf-8"))
        if submission["origin"] != self.origin:
            raise ValueError("Download must use the original service")
        history = json.loads((attempt / "completed-history.json").read_text(encoding="utf-8"))
        if history.get("status", {}).get("completed") is not True or history["status"].get("status_str") != "success":
            raise ValueError("Only completed successful outputs can be downloaded")
        if not isinstance(node_id, str) or not node_id.isdecimal() or not isinstance(index, int) or index < 0:
            raise ValueError("Invalid output selection")
        refs = history.get("outputs", {}).get(node_id, {}).get("images", [])
        if index >= len(refs):
            raise ValueError("Output selection is not part of this prompt")
        ref = refs[index]
        suffix = Path(ref["filename"]).suffix.lower()
        if suffix not in (".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm") or ref.get("type") != "output":
            raise ValueError("Unsupported candidate output")
        output = attempt / ("output-" + node_id + "-" + str(index) + suffix)
        if output.exists():
            raise ValueError("Candidate already exists; inspect its receipt instead of overwriting")
        query = urllib.parse.urlencode({key: ref.get(key, "") for key in ("filename", "subfolder", "type")})
        digest, size = hashlib.sha256(), 0
        with self.opener.open(self.origin + "/view?" + query, timeout=60) as response, output.open("xb") as target:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > 2 * 1024 ** 3:
                    raise ValueError("Candidate exceeds local asset size limit")
                digest.update(chunk)
                target.write(chunk)
        if size == 0:
            raise ValueError("Empty generated candidate")
        receipt = {"format": "narralens.comfy-candidate@1", "origin": self.origin,
                   "prompt_id": submission["prompt_id"], "output_ref": ref,
                   "path": str(output), "sha256": digest.hexdigest(), "bytes": size,
                   "state": "candidate_requires_probe_and_registration", "human_review": "NOT_RUN"}
        save(attempt / (output.name + ".receipt.json"), receipt)
        return receipt


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=("submit", "collect", "download"))
    parser.add_argument("--origin", default="http://127.0.0.1:8188")
    parser.add_argument("--attempt", type=Path, required=True)
    parser.add_argument("--workflow", type=Path)
    parser.add_argument("--node")
    parser.add_argument("--index", type=int, default=0)
    args = parser.parse_args()
    client = LocalComfy(args.origin)
    if args.action == "submit":
        if args.workflow is None:
            parser.error("submit requires --workflow")
        result = client.submit(args.workflow, args.attempt)
    elif args.action == "collect":
        result = client.collect(args.attempt)
    else:
        result = client.download(args.attempt, args.node, args.index)
    print(json.dumps(result, ensure_ascii=True))


if __name__ == "__main__":
    main()
