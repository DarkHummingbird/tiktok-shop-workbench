"""Build an offline side-by-side page from a verified board run and optional local rewrites."""
from pathlib import Path
import argparse
from catalog import HERE, fingerprint, packed
from scoring import parse

def render(source, records):
    data = parse(source.read_text())
    if source.stem != "sku-"+fingerprint(data)[:16]:
        raise ValueError("分镜报告指纹不匹配")
    display = {name:dict(rows=data[name]["rows"]) for name in ("previous","current")}
    display["current"]["inputs"] = data["current"]["inputs"]
    display["previous"]["labels"] = data["fixed"]["labels"]
    display["rewrites"] = parse(records.read_text())
    expected = {r["job"]["messageHash"] for group in ("previous","current")
                for r in data[group]["rows"] if any(i["field"]=="画面" for i in r.get("flow",{}).get("issues",[]))}
    for item in display["rewrites"]:
        expected.remove(item["job"]["messageHash"])
        row, = [r for r in data[item["group"]]["rows"] if r["job"]==item["job"]]
        if row["flow"]["issues"]!=item["issues"]:
            raise ValueError("检查结果已改变")
    if expected:
        raise ValueError("缺少返工记录")
    template = (HERE/"sku.html").read_text()
    html = template.replace("/*DATA*/null",packed(display).decode().replace("<",r"\u003c"))
    path = source.with_name("comparison-"+fingerprint(html)[:16]+".html")
    if not path.exists():
        with path.open("x") as file:
            file.write(html)
    elif path.read_text()!=html:
        raise ValueError("同名报告不一致")
    return path

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("report",type=Path)
    parser.add_argument("rewrites",type=Path)
    args=parser.parse_args()
    print(render(args.report,args.rewrites))
