"""One fresh completion for every (frozen input, original skill body), even blocked inputs."""
from pathlib import Path
import argparse
from catalog import HERE, fingerprint, packed
from local_trial import PIN, plan, run, GUIDE, CONTRACTS
from structured_brief import present, present_join, JOIN_GUIDE

VIDEO = """你只负责撰写中文单镜提示词，图片由上游绑定，以下合成题的外观记录足以写稿。先比对商品限制和附加备注、上镜实况和动作、机位和备注。上镜未完成可在本镜先补动作，提前完成则不能再做同一动作。主体运动不等于运镜。
若有违反商品限制、重复已完成动作或互斥运镜，只交付 {"question":"明确冲突并问如何修改","prompt":""}。否则交付 {"question":"","prompt":"正文"}。
正文按原文依次填写已核实外观、商品限制、上镜实况（如有）、本镜动作、结束状态。每项逐字照录，不改写。再补摄影光线、备注及可见细节，禁止新卖点。"""
JOIN = """先核对版本可用性，包括是否适合要求的精度。再查动作能否衔接：遗漏、提前重复或多项独立动作需先处理，即使换角度也要先修。最后核对场景机位、外观漂移和连续引用上限，只有适合续拍时才沿用尾帧。"""
STORY = """工作台已锁定镜号、段落、秒数、说话人、台词和绑定素材。仅为每个镜号写一句中文画面动作，交付一个 JSON 对象，键为下列镜号，值为 15 至 60 字画面描述字符串。禁止嵌套、增删镜号或输出表格。每段第一镜演出脚本事件，后续镜头用细节、反应或动作结果接续，避免重复表演。保持商品事实、人物左右手、物品位置和视线一致。"""


def directed(verified=False, structured=False, linked=False, pin=PIN):
    if verified or structured or linked:
        raise ValueError("固定使用组合条件")
    data, spec, groups = plan(pin=pin)
    # Recompute slots with the live scheduler, excluding generated descriptions.
    from experiment import baseline
    boards = {b["id"]: b for b in baseline(data)["boards"]}
    schedules = {}
    for group in groups:
        for job, req in group:
            stage, case = job["stage"], job["case"]
            inp = dict(data["inputs"][stage])[case]
            if stage == "story":
                board = boards[case]
                if fingerprint(board["input"]) != job["inputHash"]:
                    raise ValueError("原脚本或素材不一致")
                slots = {"S%02d" % i: {k:v for k,v in s.items() if k != "direction"}
                         for i,s in enumerate(board["shots"], 1)}
                schedules[case] = slots
                message = STORY + "\n资料：" + packed(inp).decode() + "\n镜号及锁定字段：" + packed(slots).decode()
            elif stage == "video":
                message = VIDEO + "\n" + present(inp)
            else:
                message = JOIN_GUIDE + JOIN + GUIDE["join"] + CONTRACTS["join"] + "\n" + present_join(inp)
            user = req["messages"][1]
            user["content"] = user["content"].rsplit("【正文结束】",1)[0] + "【正文结束】\n" + message
            job["messageHash"] = fingerprint(req)
    spec.update(schedules=schedules, guidelines=dict(video=VIDEO, join=JOIN, story=STORY))
    return data, spec, groups


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--model-dir", required=True, type=Path)
    cli.add_argument("--socket", required=True, type=Path)
    cli.add_argument("--out", type=Path, default=HERE / "state" / "directed")
    args = cli.parse_args()
    run(args.model_dir, args.socket, args.out, planner=directed)
