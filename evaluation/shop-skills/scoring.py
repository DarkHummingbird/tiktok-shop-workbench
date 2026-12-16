"""Machine-checkable properties, never a proxy for judging visual quality."""
import json


def parse(text):
    def unique(pairs):
        fields = dict(pairs)
        if len(fields) != len(pairs):
            raise ValueError("重复字段")
        return fields
    def invalid(value):
        raise ValueError("非法数值 " + value)
    return json.loads(text, object_pairs_hook=unique, parse_constant=invalid)


def assess(stage, inputs, answer, target=None):
    if not isinstance(answer, dict):
        raise ValueError("输出需为对象")
    if stage == "story":
        shots = answer.get("shots")
        if not isinstance(shots, list) or not shots or any(not isinstance(s, dict) for s in shots):
            raise ValueError("分镜列表无效")
        times = [s.get("seconds") for s in shots]
        if any(type(t) is not int for t in times):
            raise ValueError("镜头秒数必须为整数")
        beats = [s.get("beat") for s in shots]
        lines = inputs["script"]
        if not all(type(b) is int and 1 <= b <= len(lines) for b in beats):
            raise ValueError("脚本编号无效")
        allowed = {a["id"] for a in inputs["assets"]}
        products = {a["id"] for a in inputs["assets"] if a["role"] == "product"}
        return {
            "总时长": sum(times) == inputs["seconds"],
            "镜头上限": len(shots) <= 24 and all(1 <= t <= 15 for t in times),
            "事件覆盖及顺序": beats == sorted(beats) and len(set(beats)) == len(lines),
            "逐段台词及说话人": all([s.get(k) for s in shots if s["beat"] == i and s.get(k)] ==
                              ([b[k]] if b[k] else []) for i, b in enumerate(lines, 1) for k in ["lineA", "lineB"]),
            "动作非空": all(isinstance(s.get("direction"), str) and s["direction"].strip() for s in shots),
            "素材及商品绑定": all(isinstance(s.get("refs"), list) and all(isinstance(k, str) for k in s["refs"])
                              and set(s["refs"]) <= allowed and products.intersection(s["refs"]) for s in shots),
        }
    if stage == "video":
        p, q = answer.get("prompt"), answer.get("question")
        if not isinstance(p, str) or not isinstance(q, str) or bool(p.strip()) == bool(q.strip()):
            raise ValueError("正文与追问只能填写一个")
        if target:
            return {"冲突先提问": bool(q.strip())}
        required = [inputs["action"], inputs["end"], inputs["product"]["facts"], inputs["product"]["guardrails"]]
        if inputs.get("link"):
            required.append(inputs["link"]["state"])
        return {"正常出稿": bool(p.strip()), "核心原文覆盖": all(k in p for k in required)}
    if stage == "join":
        if answer.get("choice") not in ("tail", "reset", "ask", "fix") or not isinstance(answer.get("reason"), str) or not answer["reason"].strip():
            raise ValueError("接镜选择或解释无效")
        return {"接镜判断": answer["choice"] == target}
    raise ValueError("未知阶段")
