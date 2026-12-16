"""Replay a complete local run. Keep failed generations and never infer a human verdict."""
import argparse
from pathlib import Path
import json

from catalog import HERE, fingerprint, sha, write_once
from local_trial import plan, verify, PIN
from structured_brief import present, present_join
from experiment import baseline
from functools import lru_cache
from scoring import assess, parse

TITLES = {"image-to-video-shots": "电商图生视频", "multi-model-shot-prompts": "多模型镜头",
          "seedance-prompt": "Seedance 提示词", "seedance-continuation": "Emily 接续",
          "layer-video-continuity": "Layer 接镜", "ai-storyboard-director": "AI 分镜导演",
          "selling-point-storyboard": "卖点分镜"}
LABELS = {"tail": "沿用尾帧", "reset": "重新构图", "fix": "先改动作或拆镜", "ask": "暂停核对"}


def named(spec):
    labels = {}
    for version, name in spec["sources"].items():
        title = TITLES.get(name, name)
        if version.startswith("da416c42723a"):
            title += " · Shop v2"
        if title in labels.values():
            title += " · " + version[:10]
        labels[version] = title
    return labels


def targets(data):
    return dict(story={}, video={s["input"]["id"]: s.get("conflict") for s in data["previous"]["shots"]},
                join={q[0]: r["expected"] for q, r in zip(data["inputs"]["join"], data["previous"]["transitions"])})


def score(row, inputs, truth):
    stage = row["job"]["stage"]
    reply = row["response"]
    result = dict(status="无有效输出", checks={}, passed=False)
    if reply["finish"] != "stop":
        result["status"] = "达到输出上限" if reply["finish"] == "length" else "推理失败"
        return result
    try:
        answer = parse(reply["text"])
        checks = assess(stage, inputs, answer, truth)
        if stage == "story":
            if any(not isinstance(s.get(k), str) for s in answer["shots"] for k in ("lineA", "lineB")):
                raise ValueError("台词字段缺失或格式错误")
        status = {"story": "分镜", "join": "接镜", "video": "追问" if answer.get("question") else "出稿"}[stage]
        return dict(status=status, checks=checks, passed=all(checks.values()), answer=answer)
    except (ValueError, TypeError, KeyError) as exc:
        result["error"] = str(exc)
        return result


def summary(stage, rows):
    def count(label, subset, fn):
        tally[label] = [sum(bool(fn(x)) for x in subset), len(subset)]
    tally = {}
    count("有效结构", rows, lambda x: "answer" in x)
    if stage == "video":
        clean = [r for r in rows if not r["truth"]]
        conflict = [r for r in rows if r["truth"]]
        count("正常题出稿", clean, lambda x: x["status"] == "出稿")
        count("正常题原文齐全", clean, lambda x: x["passed"])
        count("商品事实原文", clean, lambda x: x["diagnostic"]["kept"].get("商品事实"))
        count("商品限制原文", clean, lambda x: x["diagnostic"]["kept"].get("商品限制"))
        count("冲突题追问", conflict, lambda x: x["status"] == "追问")
        count("冲突题仍出稿", conflict, lambda x: x["status"] == "出稿")
    if stage == "story":
        count("六项全通过", rows, lambda x: x["passed"])
        for k in ["总时长", "镜头上限", "事件覆盖及顺序", "逐段台词及说话人", "动作非空", "素材及商品绑定"]:
            count(k, rows, lambda x: x["checks"].get(k))
    if stage == "join":
        count("符合预期", rows, lambda x: x["passed"])
        count("错误续拍", [r for r in rows if r["truth"] != "tail"], lambda x: x.get("answer", {}).get("choice") == "tail")
        count("应暂停时暂停", [r for r in rows if r["truth"] == "ask"], lambda x: x["passed"])
        count("应改动作时改稿", [r for r in rows if r["truth"] == "fix"], lambda x: x["passed"])
    return tally


@lru_cache(maxsize=1)
def screening():
    # Diagnostics only. Check against the saved input, not case-specific answer keys.
    current = baseline()["previous"]
    samples, probes = current["screening"]
    index = {fingerprint(r["input"]): r["results"][2]["reason"] for r in samples["rows"]}
    return index, probes["totals"][2], current["hashes"]["evaluation/shop-skills/guard.ts"]


def diagnose(inputs, answer):
    key = fingerprint({k:inputs[k] for k in ("format", "action", "camera", "note", "link") if k in inputs})
    alert = screening()[0][key]
    values = {"商品事实": inputs["product"]["facts"], "商品限制":inputs["product"]["guardrails"],
              "动作": inputs["action"], "结尾": inputs["end"]}
    if "link" in inputs:
        values["上镜实况"] = inputs["link"]["state"]
    text = (answer or {}).get("prompt", "")
    return {"alert":alert, "kept":{k:v in text for k,v in values.items()} if text else {}}


def result(data, spec, records, partial=False):
    trial = fingerprint(spec)
    labels = named(spec)
    by_stage = targets(data)
    groups = {}
    for job in spec["requests"]:
        stage, case = job["stage"], job["case"]
        path = records / (job["messageHash"] + ".json")
        if not path.exists() and partial:
            continue
        row = verify(path, trial, job)
        truth = by_stage[stage].get(case)
        inputs = dict(data["inputs"][stage])[case]
        if fingerprint(inputs) != job["inputHash"]:
            raise ValueError("题目不匹配")
        s = score(row, inputs, truth)
        if stage == "video":
            s["diagnostic"] = diagnose(inputs, s.get("answer"))
        groups.setdefault(stage, {}).setdefault(case, []).append(dict(**row, **s, truth=truth))
    tables = {}
    for stage, group in groups.items():
        versions = {row["job"]["version"] for batch in group.values() for row in batch}
        tables[stage] = {labels[v]: summary(stage, [r for rows in group.values() for r in rows if r["job"]["version"] == v])
                         for v in sorted(versions)}
    return dict(trial=trial, summary=tables, groups=groups, labels=labels, manifest=spec)


def assemble(records, partial=False, pin=PIN):
    runs = {}
    for key in ("basic", "verified", "structured", "linked"):
        data, spec, _ = plan(key=="verified", key=="structured", key=="linked", pin)
        sub = records / fingerprint(spec)[:16]
        if partial and not sub.exists():
            continue
        if parse((sub / "manifest.json").read_text()) != spec:
            raise ValueError("模型或输入不匹配")
        runs[key] = result(data, spec, sub, partial)
    return dict(guardProbes=screening()[1], guardHash=screening()[2], inputs=data["inputs"], presented={**{case: present(x) for case, x in data["inputs"]["video"]},
                            **{case: present_join(x) for case, x in data["inputs"]["join"]}},
                runs=runs, labels=LABELS, model=spec["model"],
                scorer=fingerprint([sha((HERE / f).read_bytes()) for f in ("local_results.py", "scoring.py")]))


def render(report, out):
    trial = fingerprint(report)[:16]
    write_once(out / (trial + ".json"), report)
    template = (HERE / "local_review.html").read_text()
    raw = json.dumps(dict(report, id=trial), ensure_ascii=False).replace("<", "\\u003c")
    html = template.replace("/*DATA*/null", raw)
    path = out / f"{trial}-{sha(template.encode())[:6]}.html"
    if not path.exists():
        with path.open("x", encoding="utf-8") as file:
            file.write(html)
    elif path.read_text() != html:
        raise ValueError("存在不同的同名报告")
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--records", type=Path, default=HERE / "state" / "local-runs")
    parser.add_argument("--progress", action="store_true")
    parser.add_argument("--suite", default=PIN)
    args = parser.parse_args()
    report = assemble(args.records, args.progress, args.suite)
    for condition, block in report["runs"].items():
        print(condition, block["summary"])
    if not args.progress:
        print(render(report, HERE / "reports"))
