"""Matched comparison. Only raw inputs and direction strings enter the TS adapter."""
from pathlib import Path
import argparse
import os
import subprocess
import tempfile
from catalog import HERE, ROOT, fingerprint, packed, sha, write_once
from directed_trial import directed
from local_trial import verify
from local_results import named, score, summary, targets
from scoring import parse

REFERENCE = "6d4b85075c13cf18"
CONDITIONS = {"story":"basic", "video":"structured", "join":"linked"}


def shop(items):
    with tempfile.TemporaryDirectory(prefix="shop-compare-") as tmp:
        src, dest = Path(tmp)/"rows.json", Path(tmp)/"checked.json"
        src.write_bytes(packed(items))
        subprocess.run(["node","node_modules/vitest/vitest.mjs","run","evaluation/shop-skills/directed.test.ts"],
                       cwd=ROOT, check=True, env=dict(os.environ, SHOP_DIRECTED_INPUT=str(src), SHOP_DIRECTED_OUTPUT=str(dest),
                                                     APP_DATA_DIR=tmp, SHOP_LIVE_MEDIA="0"))
        output = parse(dest.read_text())
        return {r["job"]:r for r in output["results"]}, output["extra"]


def compare(records):
    original = parse((HERE / "reports" / (REFERENCE+".json")).read_text())
    scorer = fingerprint([sha((HERE/f).read_bytes()) for f in ("local_results.py","scoring.py")])
    if fingerprint(original)[:16] != REFERENCE or original["scorer"] != scorer:
        raise ValueError("原始报告或评分程序不匹配")
    data, spec, _ = directed()
    trial = fingerprint(spec)
    folder = records / trial[:16]
    if parse((folder/"manifest.json").read_text()) != spec:
        raise ValueError("实验清单不一致")
    rows, tasks = [], []
    for job in spec["requests"]:
        stage, case, key = job["stage"], job["case"], job["messageHash"]
        old = original["runs"][CONDITIONS[stage]]
        for setting in ("gguf","engine","server","settings","limits","contextPerSlot","slots","dataset"):
            if spec[setting] != old["manifest"][setting]:
                raise ValueError(setting)
        prior, = [r for r in old["groups"][stage][case] if r["job"]["version"] == job["version"]]
        inp = dict(data["inputs"][stage])[case]
        if any(prior["job"][k] != job[k] for k in ("inputHash","bodyHash","fixtureHash")) or fingerprint(inp) != job["inputHash"]:
            raise ValueError("题目或技能正文不匹配")
        row = verify(folder / (key+".json"), trial, job)
        task = dict(stage=stage, job=key, input=inp)
        if stage == "story" and row["response"]["finish"] == "stop":
            try:
                task["directions"] = parse(row["response"]["text"])
            except ValueError:
                pass
        tasks.append(task)
        rows.append(dict(**row, before=prior))
    controls, probes = shop(tasks)
    truth = targets(data)
    for row, task in zip(rows,tasks):
        key, stage, inp = task["job"], task["stage"], task["input"]
        case = row["job"]["case"]
        target = truth[stage].get(case)
        control = controls[key]
        row.update(control=control, truth=target)
        if stage != "story":
            row["raw"] = score(row, inp, target)
        if "answer" in control:
            answer = control["answer"]
            if stage == "story":
                for i, shot in enumerate(answer["shots"], 1):
                    slot = "S%02d" % i
                    if {k:v for k,v in shot.items() if k != "direction"} != spec["schedules"][case][slot]:
                        raise ValueError("锁定字段变化")
            delivered = {"job": row["job"], "response":{"finish":"stop","text":packed(answer).decode()}}
            row["after"] = score(delivered, inp, target)
        elif stage == "video":
            row["after"] = row["raw"]
        else:
            row["after"] = dict(status="未采用", checks={}, passed=False)
        if stage == "video":
            for col in ("raw","after"):
                prompt = row[col].get("answer",{}).get("prompt","")
                row[col]["diagnostic"] = {"kept":{name:inp["product"][field] in prompt
                    for name,field in [("商品事实","facts"),("商品限制","guardrails")]}}
    tables = {}
    for stage in CONDITIONS:
        batch = [r for r in rows if r["job"]["stage"] == stage]
        columns = ["before", "after"] if stage == "story" else ["before", "raw", "after"]
        tables[stage] = {col:summary(stage,[dict(r[col],truth=r["truth"]) for r in batch]) for col in columns}
    sources = {name:sha((ROOT/name).read_bytes()) for name in [
        "src/lib/commerce/storyboard.ts","src/lib/commerce/shot-check.ts","src/lib/commerce/continuity.ts",
        "evaluation/shop-skills/directed.test.ts","evaluation/shop-skills/directed_trial.py","evaluation/shop-skills/directed_results.py"]}
    return dict(reference=REFERENCE, conditions=CONDITIONS, scorer=scorer, sources=sources, labels=named(spec), trial=trial,
                manifest=spec, rows=rows, tables=tables, probes=probes, inputs=data["inputs"])


def render(report):
    folder = HERE / "reports"
    code = fingerprint(report)[:16]
    write_once(folder/(code+".json"),report)
    ui = (HERE/"directed.html").read_text()
    html = ui.replace("/*DATA*/null",packed(report).decode().replace("<","\\u003c"))
    file = folder/(code+"-"+sha(ui.encode())[:6]+".html")
    if not file.exists():
        with file.open("x") as f:
            f.write(html)
    elif file.read_text() != html:
        raise ValueError("同名报告内容不一致")
    return file


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--records",type=Path,default=HERE/"state"/"directed")
    r = compare(parser.parse_args().records)
    print(r["tables"])
    print(render(r))
