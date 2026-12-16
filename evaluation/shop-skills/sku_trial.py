"""Companion to directed_trial: same briefs and locks, current Shop script templates."""
from pathlib import Path
import argparse
from catalog import HERE, fingerprint, packed
from directed_trial import directed, STORY
from experiment import baseline, materialize
from local_trial import PIN, run
from versions import Registry


def current(verified=False, structured=False, linked=False, pin=PIN):
    data, spec, groups = directed(verified, structured, linked, pin)
    old = dict(data["inputs"]["story"])
    boards = baseline(sequence=True)["boards"]
    spec["plans"] = {b["id"]:b["plan"] for b in boards}
    old_slots = spec["schedules"]
    spec["schedules"] = {b["id"]:{"S%02d"%i:{k:v for k,v in s.items() if k!="direction"}
        for i,s in enumerate(b["shots"],1)} for b in boards}
    def locks(schedules):
        return {name:{k:(s["beat"],s["seconds"],s["refs"]) for k,s in slots.items()} for name,slots in schedules.items()}
    if locks(old_slots)!=locks(spec["schedules"]):
        raise ValueError("原题段落、时长或素材发生变化")
    inputs = {b["id"]: b["input"] for b in boards}
    if inputs.keys() != old.keys():
        raise ValueError("题目编号变化")
    for key, inp in inputs.items():
        if dict(old[key], script=inp["script"]) != inp:
            raise ValueError("脚本以外的商品、需求或素材有变化")
    data["inputs"]["story"] = list(inputs.items())
    reg = Registry(HERE / "state")
    groups = [g for g in groups if g[0][0]["stage"] == "story"]
    spec["sources"] = {g[0][0]["version"]: spec["sources"][g[0][0]["version"]] for g in groups}
    spec["requests"] = [job for g in groups for job, _ in g]
    spec["parentDataset"] = spec["dataset"]
    spec["dataset"] = fingerprint(inputs)
    for group in groups:
        for job, req in group:
            name = job["case"]
            inp = inputs[name]
            content = req["messages"][1]["content"]
            suffix = STORY + "\n资料：" + packed(old[name]).decode() + "\n镜号及锁定字段：" + packed(old_slots[name]).decode()
            if not content.endswith(suffix):
                raise ValueError("上轮的分镜交接格式已改变")
            req["messages"][1]["content"] = (content[:-len(suffix)] + STORY
                + "\n资料：" + packed(inp).decode() + "\n节奏建议：" + packed(spec["plans"][name]).decode()
                + "\n镜号及锁定字段：" + packed(spec["schedules"][name]).decode())
            job.update(inputHash=fingerprint(inp), messageHash=fingerprint(req),
                       fixtureHash=fingerprint(materialize(reg.sources[job["version"]],name,inp)))
    return data,spec,groups


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    for arg in ["--model-dir", "--socket", "--out"]:
        cli.add_argument(arg, required=True, type=Path)
    args = cli.parse_args()
    if args.out.exists() and any(args.out.iterdir()):
        raise ValueError("请使用新的空目录，避免复用回答")
    run(args.model_dir,args.socket,args.out,planner=current)
