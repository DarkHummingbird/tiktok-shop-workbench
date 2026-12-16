"""Score matched fresh completions and run real Shop textual checks in isolation."""
import argparse
import os
import subprocess
import tempfile
from pathlib import Path
from catalog import HERE, ROOT, fingerprint, packed, sha, write_once
from directed_results import compare, shop, score
from local_trial import verify
from scoring import parse
from sku_trial import current

REFERENCE = "5af916bfebcca084"
PREVIOUS = "ea89943ec21728a9"


def evaluate(root):
    old = parse((HERE/"reports"/(REFERENCE+".json")).read_text())
    fixed = compare(root/"fixed")
    if fingerprint(old)[:16] != REFERENCE or old["manifest"] != fixed["manifest"] or old["scorer"] != fixed["scorer"]:
        raise ValueError("固定组与上轮不一致")
    prior = {r["job"]["messageHash"]:r["response"] for r in old["rows"]}
    same = {}
    for row in fixed["rows"]:
        row.pop("before")
        key = row["job"]["messageHash"]
        stage = row["job"]["stage"]
        if prior[key].get("text") == row["response"].get("text"):
            same[stage] = same.get(stage,0)+1
    for table in fixed["tables"].values():
        table.pop("before")
    data, spec, _ = current()
    trial = fingerprint(spec)
    folder = root/"current"/trial[:16]
    if parse((folder/"manifest.json").read_text()) != spec:
        raise ValueError("新版题目清单或锁定字段不一致")
    rows, tasks = [], []
    inputs = dict(data["inputs"]["story"])
    for job in spec["requests"]:
        key = job["messageHash"]
        row = verify(folder/(key+".json"),trial,job)
        task = dict(stage="story",job=key,input=inputs[job["case"]])
        if row["response"]["finish"] == "stop":
            try:
                task["directions"] = parse(row["response"]["text"])
            except ValueError:
                pass
        rows.append(row)
        tasks.append(task)
    controls, _ = shop(tasks)
    for row,task in zip(rows,tasks):
        job = row["job"]
        control = controls[task["job"]]
        row["control"] = control
        row["after"] = dict(status="未采用",checks={},passed=False)
        if "answer" in control:
            for i,s in enumerate(control["answer"]["shots"],1):
                if {k:v for k,v in s.items() if k!="direction"} != spec["schedules"][job["case"]]["S%02d"%i]:
                    raise ValueError("合并后锁定字段变化")
            row["after"] = score(dict(job=job,response=dict(finish="stop",text=packed(control["answer"]).decode())),task["input"],None)
    prior_report = parse((HERE/"reports"/("sku-"+PREVIOUS+".json")).read_text())
    if fingerprint(prior_report)[:16] != PREVIOUS:
        raise ValueError("上轮档案校验失败")
    previous = prior_report["current"]
    if len(previous["manifest"]["requests"]) != len(spec["requests"]):
        raise ValueError("题数不匹配")
    for old_job, job in zip(previous["manifest"]["requests"],spec["requests"]):
        if any(old_job[k] != job[k] for k in ("case","bodyHash","version")):
            raise ValueError("题号或 Skill 不匹配")
    for case, inp in inputs.items():
        if dict(previous["inputs"][case],script=inp["script"])!=inp:
            raise ValueError("上轮需求或商品不匹配")
    for row in previous["rows"]:
        row["priorFlow"] = row.pop("flow",None)
    work, lookup = [], {}
    for group,batch,sources in [("fixed",fixed["rows"],dict(fixed["inputs"]["story"])),("current",rows,inputs),("previous",previous["rows"],previous["inputs"])]:
        for row in batch:
            j = row["job"]
            if j["stage"]!="story" or not row["after"]["passed"]:
                continue
            key = group+"-"+j["messageHash"]
            work.append(dict(job=key,source=sources[j["case"]],shots=row["after"]["answer"]["shots"]))
            lookup[key] = row
    with tempfile.TemporaryDirectory(prefix="sku-check-") as tmp:
        src,dst = Path(tmp)/"in.json", Path(tmp)/"out.json"
        src.write_bytes(packed(work))
        subprocess.run(["node","node_modules/vitest/vitest.mjs","run","evaluation/shop-skills/sku-flow.test.ts"],
                       cwd=ROOT,check=True,env=dict(os.environ,SHOP_FLOW_IN=str(src),SHOP_FLOW_OUT=str(dst),
                                                  APP_DATA_DIR=tmp,SHOP_LIVE_MEDIA="0"))
        for flow in parse(dst.read_text()):
            lookup.pop(flow["job"])["flow"] = flow
        if lookup:
            raise ValueError("部分分镜未检查")
    files = [HERE/f for f in ("sku_results.py","sku_trial.py","sku-flow.test.ts")]
    files.extend(ROOT/"src/lib/commerce"/(f+".ts") for f in ("story-audit","product-rules","shot-prompts","studio","camera","shot-check","sequence-plan","storyboard","story-rewrite"))
    return dict(reference=REFERENCE,previousId=PREVIOUS,previous=previous,same=same,fixed=fixed,current=dict(rows=rows,inputs=inputs,manifest=spec,trial=trial),
                sources={str(f.relative_to(ROOT)):sha(f.read_bytes()) for f in files})


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--records",type=Path,required=True)
    report = evaluate(cli.parse_args().records)
    file = HERE/"reports"/("sku-"+fingerprint(report)[:16]+".json")
    write_once(file,report)
    print(report["same"],report["fixed"]["tables"])
    for group in ["fixed","previous","current"]:
        batch = [r["flow"] for r in report[group]["rows"] if "flow" in r]
        print(group,len(batch),sum(len(r["draft"]["shots"]) for r in batch),
              {k:sum(len(r[k]) for r in batch) for k in ("issues","edits","remaining","before","blocked")})
    template = (HERE/"sku.html").read_text()
    display = {k:dict(rows=[r for r in report[k]["rows"] if r["job"]["stage"]=="story"]) for k in ["previous","current"]}
    display["current"]["inputs"] = report["current"]["inputs"]
    display["previous"]["labels"] = report["fixed"]["labels"]
    html = template.replace("/*DATA*/null",packed(display).decode().replace("<",r"\u003c"))
    target = file.with_name(file.stem+"-"+sha(template.encode())[:6]+".html")
    if not target.exists():
        with target.open("x") as f:
            f.write(html)
    elif target.read_text() != html:
        raise ValueError("同名页面不一致")
    print(target)
    print(file)
