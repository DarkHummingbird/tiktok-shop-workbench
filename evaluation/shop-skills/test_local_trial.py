import json
import socket
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from catalog import fingerprint, packed, sha
from local_trial import UnixConnection, execute, plan, verify
from local_results import score, targets, render, diagnose
from versions import HERE, Registry


class TrialTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.suites = [plan(), plan(verified=True), plan(structured=True), plan(linked=True)]
        cls.r = Registry(HERE / "state")

    def test_matrix_and_pairing(self):
        seen = set()
        for (data, spec, groups), count in zip(self.suites, [124, 64, 64, 36]):
            self.assertEqual(len(spec["requests"]), count)
            for jobs in groups:
                for job, req in jobs:
                    self.assertNotIn(job["messageHash"], seen)
                    seen.add(job["messageHash"])
                    self.assertEqual(fingerprint(req), job["messageHash"])
                    self.assertEqual(job["inputHash"], fingerprint(dict(data["inputs"][job["stage"]])[job["case"]]))
                    src = self.r.sources[job["version"]]
                    body = src["files"][src["path"]]
                    self.assertEqual(sha(body.encode()), job["bodyHash"])
                    self.assertIn(body, req["messages"][1]["content"])
                    self.assertEqual([m["role"] for m in req["messages"]], ["system", "user"])
                    self.assertNotIn("tools", req)
                    task = req["messages"][1]["content"].split("【正文结束】")[-1]
                    for key in ('"expected"', '"conflict"', '"results"', '"checks"', '不可沿用该版', '需回到商品图'):
                        self.assertNotIn(key, task)
                    for k, v in self.suites[0][1]["settings"].items():
                        self.assertEqual(req[k], v)
        self.assertEqual(len(seen), 288)

    def test_resume_only_exact_match(self):
        with TemporaryDirectory() as folder:
            job = self.suites[0][1]["requests"][0]
            trial = fingerprint(self.suites[0][1])
            row = execute(Path(folder), trial, job, lambda: {"finish": "stop", "text": "{}"})
            self.assertEqual(execute(Path(folder), trial, job, lambda: self.fail("重复推理")), row)
            with self.assertRaises(ValueError):
                execute(Path(folder), trial, dict(job, case="wrong"), lambda: {})
            file = next(Path(folder).glob("*.json"))
            changed = json.loads(file.read_text())
            changed["row"]["response"]["text"] = "changed"
            file.write_bytes(packed(changed))
            with self.assertRaises(ValueError):
                verify(file, trial, job)

    def test_no_network_fallback(self):
        with patch("socket.socket") as factory:
            client = UnixConnection("/example/local.sock")
            client.connect()
            factory.assert_called_once_with(socket.AF_UNIX, socket.SOCK_STREAM)
            factory.return_value.connect.assert_called_once_with("/example/local.sock")

    def test_unusable_replies_are_failures(self):
        for reply in [{"finish": "length"}, {"finish": "error"}, {"finish": "stop", "text": "not JSON"},
                      {"finish": "stop", "text": '{"question":"?","prompt":"x"}'},
                      {"finish": "stop", "text": '{"question":"?","question":"?","prompt":""}'}]:
            outcome = score({"job": {"stage":"video"}, "response": reply}, {}, True)
            self.assertFalse(outcome["passed"])
            self.assertNotIn("answer", outcome)

    def test_conflict_remains_unapproved(self):
        data = self.suites[0][0]
        item = dict(data["inputs"]["video"])["D3"]
        row = dict(job=dict(stage="video"), response=dict(finish="stop",text='{"prompt":"再开盖","question":""}'))
        outcome = score(row, item, targets(data)["video"]["D3"])
        self.assertFalse(outcome["passed"])
        self.assertTrue(diagnose(item, outcome["answer"])["alert"])
        self.assertEqual(outcome["status"], "出稿")

    def test_html_does_not_execute_generated_text(self):
        with TemporaryDirectory() as folder:
            report = {"message":"</script><script>alert(1)</script>"}
            path = render(report, Path(folder))
            self.assertNotIn("<script>alert(1)", path.read_text())
            self.assertEqual(render(report, Path(folder)), path)


if __name__ == "__main__":
    unittest.main()
