"""Run from the workbench root with python3 evaluation/shop-skills/lab.py run."""
import argparse
import json
from pathlib import Path
from catalog import HERE, STAGES, sha, fingerprint, local_modules, write_once
from experiment import baseline, cases_for, exercise, materialize, suite
from versions import Registry
from scoring import parse, assess


def prepare(registry, data):
    cases = suite(data)
    previous = data["previous"]
    entries = []
    for v, src in registry.sources.items():
        checks = exercise(src, cases)
        entries.append(dict(version=v, name=src["name"], stage=src["stage"], receipts=checks))
    for stage, rows in cases.items():
        group = [e for e in entries if e["stage"] == stage and registry.sources[e["version"]]["kind"] == "SKILL.md"]
        if len(group) < 2 or any([(r["case"], r["inputHash"]) for r in e["receipts"]] !=
                                 [(k, fingerprint(x)) for k, x in rows] for e in group):
            raise ValueError("同组题目不一致")
    boards = [dict(**b, checks=assess("story", b["input"], b)) for b in data["boards"]]
    grades = []
    for path in sorted((registry.folder / "grades").glob("*.json")):
        g = parse(path.read_text())
        if path.stem != fingerprint(g):
            raise ValueError("评测记录与文件名不匹配")
        grades.append(dict(source=g["reply"]["source"], case=g["reply"]["case"],
                           packetHash=g["reply"]["packetHash"], checks=g["checks"], run=g["run"]))
    return dict(mode="offline-fixture", grades=grades, active={k: v[-1] for k, v in registry.stack.items()},
                history=registry.events, catalogHash=fingerprint(registry.index), sources=entries,
                modules=list(local_modules()), stages=STAGES, inputs=cases, boards=boards,
                previous=previous, harness={f: sha((HERE / f).read_bytes()) for f in
                  ["lab.py", "experiment.py", "catalog.py", "versions.py", "scoring.py", "baseline.test.ts"]})


def render(registry, result, destination):
    code = fingerprint(result)[:16]
    write_once(destination / (code + ".json"), result)
    ui = (HERE / "lab.html").read_text()
    view = dict(result, runId=code, catalog=registry.index["rows"], packages=registry.sources)
    content = json.dumps(view, ensure_ascii=False).replace("<", "\\u003c")
    html = ui.replace("/*REPORT*/null", content)
    report = destination / (code + "-" + sha(ui.encode())[:6] + ".html")
    if not report.exists():
        with report.open("x", encoding="utf-8") as file:
            file.write(html)
    elif report.read_text() != html:
        raise ValueError("报告内容不一致，已保留旧文件")
    return report


def export_packet(registry, result, stage, case, version=None):
    v = registry.resolve(version) if version else result["active"][stage]
    src = registry.sources[v]
    if src["stage"] != stage:
        raise ValueError("阶段不匹配")
    choices = dict(cases_for(src, result["inputs"]))
    if case not in choices:
        raise ValueError("案例不属于本阶段")
    packet = materialize(src, case, choices[case])
    record = next(item for item in result["sources"] if item["version"] == v)
    expected = next(r for r in record["receipts"] if r["case"] == case)
    if fingerprint(packet) != expected["packetHash"]:
        raise ValueError("请求内容与记录不一致")
    return packet


def grade(result, answer):
    # Source and case must have actually been prepared together in this run.
    entry = next((e for e in result["sources"] if e["version"] == answer["source"]), None)
    if not entry:
        raise ValueError("版本未参与实验")
    stage, case = entry["stage"], answer["case"]
    row = next((r for r in entry["receipts"] if r["case"] == case), None)
    if not row or answer["packetHash"] != row["packetHash"] or answer["mode"] != "offline-fixture":
        raise ValueError("实验回包与请求不匹配")
    inputs = dict(result["inputs"][stage])
    if case not in inputs:
        raise ValueError("独立模板只校验绑定，不参与通用评分")
    previous = result["previous"]
    truth = None
    if stage == "join":
        truth = previous["transitions"][list(inputs).index(case)]["expected"]
    if stage == "video":
        truth = next(s.get("conflict") for s in previous["shots"] if s["input"]["id"] == case)
    return assess(stage, inputs[case], answer["output"], truth)


def main():
    cli = argparse.ArgumentParser(description="Shop Skill 研发实验，仅离线，不改生产配置")
    cli.add_argument("--state", type=Path, default=HERE / "state")
    tasks = cli.add_subparsers(dest="operation", required=True)
    for op in ["run", "list", "add", "pin", "rollback", "packet", "grade"]:
        cmd = tasks.add_parser(op)
        if op in ("add", "pin", "rollback", "packet"):
            cmd.add_argument("stage", choices=STAGES)
        if op in ("add", "pin"):
            cmd.add_argument("version")
        if op == "add":
            cmd.add_argument("file")
        if op in ("add", "pin", "rollback"):
            cmd.add_argument("reason")
        if op == "packet":
            cmd.add_argument("case")
            cmd.add_argument("--version")
            cmd.add_argument("--out", type=Path, required=True)
        if op == "grade":
            cmd.add_argument("response", type=Path)
    args = cli.parse_args()
    reg = Registry(args.state)
    op = args.operation
    if op in ("add", "pin", "rollback"):
        print(reg.change(op, args.stage, args.reason, getattr(args, "version", None), getattr(args, "file", None)))
        return
    if op == "list":
        for key, src in reg.sources.items():
            print("*" if reg.stack[src["stage"]][-1] == key else "-", src["stage"], src["name"], key[:12])
        for row in reg.events:
            print(row["data"])
        return
    result = prepare(reg, baseline())
    if op == "run":
        print(render(reg, result, HERE / "reports"))
    if op == "packet":
        packet = export_packet(reg, result, args.stage, args.case, args.version)
        write_once(args.out, dict(packetHash=fingerprint(packet), **packet))
    if op == "grade":
        raw = parse(args.response.read_text())
        checks = grade(result, raw)
        print(checks)
        entry = dict(run=fingerprint({**result, "grades": []}), reply=raw, checks=checks)
        write_once(args.state / "grades" / (fingerprint(entry) + ".json"), entry)
        if not all(checks.values()):
            raise SystemExit(1)


if __name__ == "__main__":
    try:
        main()
    except (KeyError, TypeError, ValueError, OSError) as exc:
        raise SystemExit("实验已停止 · " + str(exc))
