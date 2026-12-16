"""A presentation-only adapter. No case labels, expected decisions or model answers."""
from catalog import packed

GUIDE = """现在你是视频提示词撰稿员。当前阶段由你完成写作，另一个工作流负责绑定原图。上游已给出人工核对过的合成演练记录。
用下面 Skill 的写法直接给出一条中文单镜视频提示词。逐字保留已核实外观、限制、动作、结束状态和已有接镜实况。首帧是动作发生前，结束状态是目标，两者应当允许变化。固定机位表示摄影机不移动，主体可以移动。运镜备注可以补充画面细节。
默认写稿。只有当要求违反商品限制、已完成的同一动作被重复要求、机位明确互斥或确有无法执行的关键缺口时，才改为问一个具体问题。禁止杜撰卖点。
严格交付一个对象：写稿时 {"prompt":"完整正文","question":""}，遇到实质冲突时 {"prompt":"","question":"具体追问"}。"""


def present(task):
    product = task["product"]
    link = task.get("link")
    motion = {"still":"固定机位", "push":"缓慢推近", "pull":"缓慢拉远"}[task["camera"]]
    lines = [
        f"任务：{task['format']}，{task['model']}，{task['seconds']} 秒，{task['ratio']}。",
        "商品：" + product["name"],
        "已核实外观：" + product["facts"],
        "商品限制：" + product["guardrails"],
        "首帧光线：" + task["light"],
    ]
    if link:
        lines += ["上镜实况：" + link["state"], "状态记录：" + packed(dict(mode=link["mode"], result=link["result"])).decode()]
    lines += ["本镜动作：" + task["action"], "结束状态：" + task["end"],
              "摄影机：" + motion, "附加备注：" + (task["note"] or "无")]
    return "\n".join(lines)

JOIN_GUIDE = """这是基于人工核对记录的一步接镜决策，不写视频提示词，不需看图。以当前文字记录为有效的演练事实。
未另行标记时，假设处于同场同角度，当前上镜已经核准且可读，商品及人物核准图可用，动作按计划完成。每题单独判断，明示情况优先于默认假设。
根据下面的事实选择当前最合适的一步，给一句理由。"""


def present_join(task):
    flags = task["observation"]
    definitions = {"angle":"机位角度有变化", "scene":"切换场景", "drift":"已观察到外观偏移",
                   "rejected":"上一版本已被退回", "unreadable":"末帧不能读取且无描述",
                   "draftOnly":"手里只有粗剪版", "exact":"本次要求精确对齐",
                   "multiple":"本镜安排多项独立动作", "stale":"选版记录失效",
                   "missing":"上镜动作没有完成，并非缺少文件", "early":"上镜已提前完成下一个动作"}
    notes = [desc for k, desc in definitions.items() if flags.get(k)]
    if "depth" in flags:
        notes.append(f"连续使用尾帧 {flags['depth']} 次")
    return "现场描述：" + task["scene"] + "。核对记录：" + ("；".join(notes) or "没有额外标记")
