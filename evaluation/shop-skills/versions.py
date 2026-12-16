"""Append-only experiment selection. No production settings or databases."""
from datetime import datetime, timezone
from pathlib import Path
import json
import re
from catalog import HERE, STAGES, fingerprint, sha, write_once
from experiment import check_source


def token(value):
    if not re.fullmatch(r"[0-9a-f]{64}", value):
        raise ValueError("版本编号无效")
    return value


def read_source(repo, version):
    src = json.loads((repo / (token(version) + ".json")).read_text())
    if fingerprint(src) != version:
        raise ValueError("快照已改变，拒绝加载")
    check_source(src)
    return src


class Registry:
    def __init__(self, folder, archive=HERE / "archive"):
        self.folder = folder
        self.archive = archive
        self.index = json.loads((archive / "index.json").read_text())
        self.sources = {}
        self.initial = {}
        for name, version in self.index["sources"].items():
            src = read_source(archive, version)
            if name != src["name"]:
                raise ValueError("版本与目录不匹配")
            self.sources[version] = src
            if src["kind"] == "SKILL.md":
                self.initial.setdefault(src["stage"], []).append(version)
        self.stack = {stage: [versions[0]] for stage, versions in self.initial.items()}
        self.events = []
        for file in sorted((folder / "log").glob("*.json")):
            row = json.loads(file.read_text())
            if file.name != self.next_file().name or row["parent"] != self.head() or fingerprint(row["data"]) != row["hash"]:
                raise ValueError("实验历史不连续")
            self.apply(row["data"])
            self.events.append(row)

    def head(self):
        return fingerprint(self.events[-1] if self.events else self.index["sources"])

    def next_file(self):
        return self.folder / "log" / f"{len(self.events)+1:06}.json"

    def resolve(self, key):
        hits = [k for k, src in self.sources.items() if src["name"] == key or (len(key) >= 8 and k.startswith(key))]
        if len(hits) != 1:
            raise ValueError("版本不存在或名称重复，请使用至少八位的唯一版本摘要")
        return hits[0]

    def apply(self, event):
        op, stage, v = event["action"], event["stage"], event["version"]
        stack = self.stack[stage]
        if op == "add":
            src = read_source(self.folder / "versions", v)
            if src["stage"] != stage or v in self.sources or src["base"] not in self.sources:
                raise ValueError("候选与基准不符")
            self.sources[v] = src
        elif op == "pin":
            if self.sources[v]["stage"] != stage or self.sources[v]["kind"] != "SKILL.md" or v == stack[-1]:
                raise ValueError("只能选择同任务且不同的 Skill 版本")
            stack.append(v)
        elif op == "rollback" and len(stack) >= 2 and stack[-2] == v:
            stack.pop()
        else:
            raise ValueError("没有可回退的版本")

    def change(self, op, stage, reason, key=None, file=None):
        if stage not in STAGES or not reason.strip():
            raise ValueError("请填写任务和变更原因")
        if op == "rollback":
            if len(self.stack[stage]) < 2:
                raise ValueError("没有可回退的版本")
            v = self.stack[stage][-2]
        else:
            v = self.resolve(key)
        if op == "add":
            original = self.sources[v]
            if original["kind"] != "SKILL.md" or original["stage"] != stage:
                raise ValueError("只能从同任务的 Skill 建立实验版本")
            path = Path(file)
            if path.suffix.lower() != ".md" or path.stat().st_size > 500000:
                raise ValueError("仅接收本地 Markdown 文本，最大 500 KB")
            body = path.read_bytes().decode()
            if not body.strip() or "\x00" in body or any(s["sha"] == sha(body.encode()) for s in self.sources.values()):
                raise ValueError("无效或重复的正文")
            src = {**original, "base": v, "version": "本地修改 " + sha(body.encode())[:12],
                   "sha": sha(body.encode()), "files": {**original["files"], original["path"]: body}}
            v = fingerprint(src)
            write_once(self.folder / "versions" / (v + ".json"), src)
        event = dict(action=op, stage=stage, version=v, reason=reason.strip(), at=datetime.now(timezone.utc).isoformat())
        record = dict(data=event, parent=self.head(), hash=fingerprint(event))
        self.apply(event)
        write_once(self.next_file(), record)
        self.events.append(record)
        return v
