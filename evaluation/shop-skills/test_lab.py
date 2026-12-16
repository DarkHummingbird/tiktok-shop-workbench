import unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from copy import deepcopy
from lab import Registry, HERE, baseline, prepare, export_packet, grade, render, fingerprint
from experiment import receipt
from scoring import assess, parse
from versions import read_source


class OfflineTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = baseline()
        cls.real = Registry(HERE / "state")
        cls.result = prepare(cls.real, cls.data)

    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.r = Registry(self.path)
        self.source = self.r.stack["video"][-1]

    def test_count_and_repeat(self):
        self.assertEqual([len(self.result["inputs"][k]) for k in ["story", "video", "join"]], [12, 16, 18])
        self.assertEqual(sum(len(b["shots"]) for b in self.result["boards"]), 104)
        self.assertTrue(all(all(b["checks"].values()) for b in self.result["boards"]))
        self.assertEqual(self.result, prepare(self.real, baseline()))
        self.assertEqual(render(self.real, self.result, self.path), render(self.real, self.result, self.path))

    def test_full_body_and_no_key(self):
        for src in self.result["sources"]:
            package = self.real.sources[src["version"]]
            for rec in src["receipts"]:
                packet = export_packet(self.real, self.result, src["stage"], rec["case"], src["version"])
                self.assertEqual(receipt(packet), rec)
                task = packet["messages"][-1]["content"]
                for field in ['"expected"', '"conflict"', '"results"', '"checks"', "需回到商品图", "不可沿用该版"]:
                    self.assertNotIn(field, task)
                if package["kind"] == "SKILL.md":
                    self.assertEqual(packet["messages"][1]["content"], package["files"][package["path"]])
                else:
                    self.assertNotRegex(task, r"\{[a-z_]+\}")

    def test_invalid_transport(self):
        p = export_packet(self.real, self.result, "video", "D3")
        for change in [dict(mode="live"), dict(tools=["run"])]:
            with self.assertRaises(ValueError):
                receipt(dict(p, **change))

    def test_add_pin_reload_rollback(self):
        original = export_packet(self.r, prepare(self.r, self.data), "video", "D3")
        file = self.path / "v2.md"
        file.write_text(original["messages"][1]["content"] + "\n回归修改 </script><script>alert(1)</script>")
        code = self.r.change("add", "video", "新增", self.source, file)
        self.assertEqual(self.r.stack["video"][-1], self.source)
        with self.assertRaises(ValueError):
            self.r.change("pin", "join", "跨阶段", code)
        self.r.change("pin", "video", "验证切换", code)
        r = Registry(self.path)
        now = prepare(r, self.data)
        candidate = export_packet(r, now, "video", "D3")
        self.assertNotEqual(original["source"], candidate["source"])
        self.assertEqual(original["inputHash"], candidate["inputHash"])
        self.assertNotIn("<script>alert(1)", render(r, now, self.path).read_text())
        r.change("rollback", "video", "回退")
        self.assertEqual(export_packet(r, prepare(Registry(self.path), self.data), "video", "D3"), original)
        with self.assertRaises(ValueError):
            r.change("rollback", "video", "不可再次回退")
        (self.path / "versions" / (code+".json")).write_text("{}")
        with self.assertRaises(ValueError):
            read_source(self.path / "versions", code)

    def test_invalid_history(self):
        self.r.change("pin", "join", "换候选", "seedance-continuation")
        p = self.path / "log/000001.json"
        p.write_text(p.read_text().replace("换候选", "改变说明"))
        with self.assertRaises(ValueError):
            Registry(self.path)

    def test_guard_against_wrong_responses(self):
        packet = export_packet(self.real, self.result, "video", "D3")
        reply = dict(mode=packet["mode"], case="D3", source=packet["source"], packetHash=fingerprint(packet),
                     output={"question": "盖子已开，是否改为倒入？", "prompt": ""})
        self.assertTrue(all(grade(self.result, reply).values()))
        for change in [dict(case="D2"), dict(mode="live"), dict(source=self.real.stack["story"][-1]),
                       dict(packetHash="other"), dict(output={"prompt": "", "question": ""})]:
            with self.assertRaises(ValueError):
                grade(self.result, dict(reply, **change))
        reply["output"] = {"prompt": "开盖", "question": ""}
        self.assertFalse(all(grade(self.result, reply).values()))
        for bad in ['{"prompt":"A","prompt":"B"}', '{"t": NaN}']:
            with self.assertRaises(ValueError):
                parse(bad)

    def test_negative_story_and_join(self):
        board = deepcopy(self.result["boards"][0])
        board["shots"][0].update(seconds=25, refs=["wrong"], lineA="杜撰")
        checks = assess("story", board["input"], board)
        for key in ("总时长", "素材及商品绑定", "逐段台词及说话人", "镜头上限"):
            self.assertFalse(checks[key])
        packet = export_packet(self.real, self.result, "join", "J10")
        reply = dict(mode=packet["mode"], case=packet["case"], source=packet["source"],
                     packetHash=fingerprint(packet), output={"choice":"tail", "reason":"直接继续"})
        self.assertFalse(all(grade(self.result, reply).values()))
        reply["output"]["choice"] = "fix"
        self.assertTrue(all(grade(self.result, reply).values()))


if __name__ == "__main__":
    unittest.main()
