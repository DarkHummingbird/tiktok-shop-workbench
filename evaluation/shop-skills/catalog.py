"""Read-only import of the prior local survey. No downloads or execution of skill code."""
import csv
import hashlib
import json
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
STAGES = {"story": "分镜设计", "video": "视频提示词", "join": "剧情连贯"}
SELECTED = {
    "selling-point-storyboard": "story", "ai-storyboard-director": "story",
    "image-to-video-shots": "video", "multi-model-shot-prompts": "video", "seedance-prompt": "video",
    "seedance-continuation": "join", "layer-video-continuity": "join",
}
TEMPLATES = {
    "segment_plan_zh": ("story", "按动作和台词分段"),
    "segment_design_zh": ("story", "在片段内设计镜头"),
    "staging_continuity_zh": ("join", "检查人物站位、朝向与空间"),
}
# The existing code remains the only runtime. No imports, credentials or provider clients here.
MODULES = [
    ("ClipForge", "dd3b019", "AGPL-3.0", "脚本多视角审核", "skills/script-judges/SKILL.md"),
    ("ClipForge", "dd3b019", "AGPL-3.0", "外部助手制作流程", "skills/clipforge-video/SKILL.md"),
    ("Atlas", "18ec178", "MIT", "首帧提示词", "src/lib/vendor/atlas-marketing-studio/shot-image-prompts.ts"),
    ("Atlas", "18ec178", "MIT", "逐镜请求与参考绑定", "src/lib/vendor/atlas-marketing-studio/shot-submissions.ts"),
    ("ImageStudio", "d3622ac", "MIT", "商品图策划", "src/lib/vendor/image-studio/listing-plans.ts"),
    ("ImageStudio", "d3622ac", "MIT", "候选定稿", "src/lib/vendor/image-studio/project-finals.ts"),
]
SHOP = {
    "creation-skills": "玩法路由、追问、创意、改镜", "creation-agent": "建项与偏好",
    "shot-conversation": "多轮单镜改稿", "storyboard": "脚本与分镜初排",
    "studio": "定妆、首帧、运镜及声音参数", "shot-prompts": "逐镜提示词",
    "continuity": "选版及实际接镜", "vision-review": "模拟视觉检查",
    "vision-repair": "单镜返工", "script-review": "脚本评审", "product-image-plan": "商品图规划",
}


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def packed(data):
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def fingerprint(data):
    return sha(packed(data))


def write_once(path, data):
    raw = packed(data) + b"\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with path.open("xb") as f:
            f.write(raw)
    except FileExistsError:
        if path.read_bytes() != raw:
            raise ValueError(f"已有文件不一致，保留原文件 {path}")


def local_modules():
    modules = MODULES + [("Shop", "工作树", "AGPL-3.0", desc, f"src/lib/commerce/{name}.ts")
                         for name, desc in SHOP.items()]
    for origin, version, license_name, desc, name in modules:
        raw = (ROOT / name).read_bytes()
        ids = re.findall(r'id: "([a-z.]+)", version: (\d+)', raw.decode())
        tags = sorted(set(f"{k} v{v}" for k, v in ids))
        yield dict(name=name.split("/")[-2] if name.endswith(".md") else Path(name).stem,
                   origin=origin, kind="SKILL.md" if name.endswith(".md") else "源码模块",
                   version=version, license=license_name, purpose=desc, path=name,
                   tags=tags, sha=sha(raw))


def import_survey(survey, shortfilm):
    rows, sources = [], {}
    with (survey / "Skill索引.csv").open(encoding="utf-8-sig") as stream:
        for row in csv.DictReader(stream):
            path = (survey / row["本地路径"]).resolve()
            repo = row["仓库"]
            home = (survey / "sources" / repo.replace("/", "__")).resolve()
            home.relative_to((survey / "sources").resolve())
            audit = json.loads((survey / "audit" / (home.name + ".json")).read_text())
            hashes = {f["path"]: f["sha256"] for f in audit["files"]}
            def verified(file):
                key = file.resolve().relative_to(home).as_posix()
                raw = file.read_bytes()
                if sha(raw) != hashes[key]:
                    raise ValueError(f"与来源审计值不符 {key}")
                return key, raw.decode("utf-8")
            entry, body = verified(path)
            if audit["repo"] != repo or audit["sha"] not in row["原文"]:
                raise ValueError(repo)
            name = row["名称"]
            source = dict(name=name, kind="SKILL.md", origin=repo, version=audit["sha"],
                          license=row["许可线索"], url=row["原文"], purpose=row["适用和限制"],
                          sha=hashes[entry], path=entry, stage=SELECTED.get(name))
            rows.append(source)
            if name not in SELECTED:
                continue
            if source["license"] not in ("MIT", "Apache-2.0"):
                raise ValueError(name)
            files = {path, home / "LICENSE"}
            files.update(path.parent / p for p in re.findall(r'\]\(([^):]*?\.md)\)', body))
            if name == "ai-storyboard-director":
                files.update((path.parent / "references").glob("*.md"))
                files.add(path.parent / "LICENSE")
            if (home / "NOTICE").is_file():
                files.add(home / "NOTICE")
            sources[name] = dict(source, files=dict(verified(f) for f in files))
    license_text = (shortfilm / "LICENSE").read_bytes().decode()
    if not license_text.startswith("MIT License"):
        raise ValueError("请核实 ShortFilm 许可")
    for name, (stage, purpose) in TEMPLATES.items():
        path = f"backend/prompts/storyboard/{name}.txt"
        raw = (shortfilm / path).read_bytes()
        src = dict(name=name, kind="提示词模板", origin="ShortFilm 本地快照", path=path,
                   version=sha(raw)[:12], license="MIT", purpose=purpose, sha=sha(raw), stage=stage)
        rows.append(src)
        sources[name] = dict(src, files={path: raw.decode(), "LICENSE": license_text})
    if set(sources) != set(SELECTED) | set(TEMPLATES):
        raise ValueError("候选不完整")
    out = HERE / "archive"
    manifest = {"rows": rows, "sources": {}}
    for name, source in sources.items():
        code = fingerprint(source)
        write_once(out / (code + ".json"), source)
        manifest["sources"][name] = code
    write_once(out / "index.json", manifest)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("survey", type=Path)
    parser.add_argument("shortfilm", type=Path)
    args = parser.parse_args()
    import_survey(args.survey, args.shortfilm)
