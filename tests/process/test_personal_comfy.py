"""Unit provider protocol only; no generated-media acceptance claim."""
import importlib.util
import json
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock

spec = importlib.util.spec_from_file_location("personal_comfy", Path(__file__).parents[2] / "tools/personal-comfy.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PersonalComfyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.graph = self.root / "workflow.json"
        self.graph.write_text(json.dumps({"1": {"class_type": "SaveImage", "inputs": {}}}))
        self.attempt = self.root / "attempt"
        self.client = module.LocalComfy("http://127.0.0.1:8188")

    def test_rejects_external_or_credentialled_origin(self):
        for url in ("https://example.org", "http://user@127.0.0.1:8188", "http://127.0.0.1:8188/x"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                module.LocalComfy(url)

    def test_shared_queue_busy_never_submits_or_creates_an_attempt(self):
        self.client.request = Mock(return_value={"queue_running": [1], "queue_pending": []})
        self.assertEqual(self.client.submit(self.graph, self.attempt)["state"], "busy")
        self.client.request.assert_called_once_with("/queue")
        self.assertFalse(self.attempt.exists())

    def test_partner_node_is_refused_before_submission(self):
        self.client.request = Mock(side_effect=[{}, {"SaveImage": {"api_node": True}}])
        with self.assertRaises(ValueError):
            self.client.submit(self.graph, self.attempt)
        self.assertFalse(self.attempt.exists())

    def test_success_is_persisted_and_existing_attempt_is_never_resubmitted(self):
        self.client.request = Mock(side_effect=[{}, {"SaveImage": {}}, {"prompt_id": "real-id"}])
        self.assertEqual(self.client.submit(self.graph, self.attempt)["prompt_id"], "real-id")
        self.assertTrue((self.attempt / "request.json").is_file())
        self.assertEqual(json.loads((self.attempt / "submission.json").read_text())["prompt_id"], "real-id")
        before = self.client.request.call_count
        with self.assertRaises(ValueError):
            self.client.submit(self.graph, self.attempt)
        self.assertEqual(self.client.request.call_count, before)

    def test_unknown_submission_retains_intent_and_cannot_repeat_the_post(self):
        self.client.request = Mock(side_effect=[{}, {"SaveImage": {}}, TimeoutError()])
        with self.assertRaises(TimeoutError):
            self.client.submit(self.graph, self.attempt)
        self.assertTrue((self.attempt / "submission-intent.json").is_file())
        self.assertFalse(json.loads((self.attempt / "submission-unknown.json").read_text())["automatic_retry"])
        with self.assertRaises(ValueError):
            self.client.submit(self.graph, self.attempt)
        self.assertEqual(self.client.request.call_count, 3)

    def test_collect_reads_same_prompt_and_never_generates_or_adopts(self):
        self.attempt.mkdir()
        module.save(self.attempt / "submission.json", {"origin": self.client.origin, "prompt_id": "job/with-slash"})
        row = {"status": {"completed": True, "status_str": "success"}, "outputs": {"1": {"images": [{"filename": "a.png"}]}}}
        self.client.request = Mock(return_value={"job/with-slash": row})
        result = self.client.collect(self.attempt)
        self.assertEqual(result["state"], "completed")
        self.client.request.assert_called_once_with("/history/job%2Fwith-slash")
        self.assertEqual(result["outputs"], row["outputs"])

    def test_download_is_owned_completed_candidate_only_and_never_overwrites(self):
        self.attempt.mkdir()
        module.save(self.attempt / "submission.json", {"origin": self.client.origin, "prompt_id": "owned-job"})
        module.save(self.attempt / "completed-history.json", {
            "status": {"completed": True, "status_str": "success"},
            "outputs": {"14": {"images": [{"filename": "video.mp4", "subfolder": "own", "type": "output"}]}}})
        self.client.opener.open = Mock(return_value=io.BytesIO(b"encoded-candidate"))
        result = self.client.download(self.attempt, "14")
        self.assertEqual(result["prompt_id"], "owned-job")
        self.assertEqual(result["state"], "candidate_requires_probe_and_registration")
        self.assertEqual(result["sha256"], module.hashlib.sha256(b"encoded-candidate").hexdigest())
        self.assertEqual(Path(result["path"]).read_bytes(), b"encoded-candidate")
        with self.assertRaises(ValueError):
            self.client.download(self.attempt, "14")
        with self.assertRaises(ValueError):
            self.client.download(self.attempt, "other-job")
        self.client.opener.open.assert_called_once()


if __name__ == "__main__":
    unittest.main(verbosity=2)
