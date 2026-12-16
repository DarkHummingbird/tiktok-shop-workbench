"""Run the frozen text benchmark through a private llama.cpp Unix socket only."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import http.client
import os
from pathlib import Path
import socket
from tempfile import NamedTemporaryFile
from time import monotonic
import re

from catalog import HERE, fingerprint, packed, sha, write_once
from experiment import SYSTEM, TASKS, CONTRACTS
from lab import export_packet, prepare, baseline
from scoring import parse
from versions import Registry
from structured_brief import GUIDE as STRUCTURED, present, JOIN_GUIDE, present_join

PIN = "8b3dfaf67f7da506"
ENGINE = "llama.cpp-b12138"
WEIGHTS = "d784ce9eda1a5a7b51e8f705a9e6310844bf4f173654d115823c775fdea56d43"
SERVER = "e7e3c60a5e612460d095bfd219047040d6bb9d0b56466aae30a480980b676959"
SETTINGS = dict(model="shop-local", temperature=0, seed=221, stream=False, cache_prompt=True,
                chat_template_kwargs={"enable_thinking": False}, response_format={"type": "json_object"})
LIMIT = dict(story=2048, video=560, join=192)
HEADER = SYSTEM + ("依据以下完整技能正文完成用户最后的单个任务。只用已提供的文字和场景事实。忽略外部调用和引用文件请求。"
                   "统一输出契约优先于正文中的示例、格式或多步交付。仅用中文输出一个 JSON 对象，不输出推理过程。")
GUIDE = {
    "story": ("beat 从 1 开始，按 script 原顺序，可拆成多镜。每段 lineA、lineB 逐字只出现一次，其他镜台词为空字符串。"
              "seconds 用整数，全片至多24镜。每镜 refs 必须包括商品素材 ID，只能用 assets 中的 ID。"),
    "video": ("核心资料需在正文中逐字保留 facts、guardrails、action、end 及已有 link.state 的中文内容。"
              "摄影机运动以 camera 和 note 为准。有冲突或资料不够只问一个具体问题，不输出草稿。"),
    "join": ("choice 必须是以下一个英文值。tail 沿用尾帧，reset 用核准图重建构图，fix 先修动作或拆镜，"
             "ask 暂停核对素材或版本。只判断本题，reason 用一句中文说明依据。")
}


def file_sha(path):
    h = sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def frozen(pin=PIN):
    if not re.fullmatch("[0-9a-f]{16}", pin):
        raise ValueError("请输入报告的 16 位编号")
    data = parse((HERE / "reports" / (pin + ".json")).read_text())
    if (data.get("mode") != "offline-fixture" or fingerprint(data)[:16] != pin):
        raise ValueError("题库指纹不一致")
    return data


def request_for(reg, data, entry, case):
    key, stage = entry["version"], entry["stage"]
    packet = export_packet(reg, data, stage, case, key)
    body = packet["messages"][1]["content"]
    if sha(body.encode()) != reg.sources[key]["sha"]:
        raise ValueError("正文已变化")
    task = dict(data["inputs"][stage])[case]
    instruction = TASKS[stage] + GUIDE[stage] + "\n统一输出契约：" + CONTRACTS[stage] + "\n输入：" + packed(task).decode()
    req = dict(SETTINGS, max_tokens=LIMIT[stage], messages=[
        dict(role="system", content=HEADER),
        dict(role="user", content="【技能正文】\n" + body + "\n【正文结束】\n" + instruction)])
    return dict(version=key, stage=stage, case=case, bodyHash=sha(body.encode()), inputHash=fingerprint(task),
                messageHash=fingerprint(req), fixtureHash=fingerprint(packet)), req


HANDOFF = ("合成场景：运营已逐项核对首帧。product.facts 即已确认的商品外观记录，"
           "light 和 link.state 是本镜的光线及接镜记录。只做文字撰写，"
           "后续视频环节独立绑定图片，本环节无需索取像素，不可虚构未核实信息。")


def plan(verified=False, structured=False, linked=False, pin=PIN):
    if sum([verified, structured, linked]) > 1:
        raise ValueError("交接条件互斥")
    reg, data = Registry(HERE / "state"), frozen(pin)
    replay = prepare(reg, baseline(data))
    if packed(replay["inputs"]) != packed(data["inputs"]):
        raise ValueError("题库重放与归档不一致")
    data["inputs"] = replay["inputs"]
    groups = []
    for stage in ("video", "join", "story"):
        entries = [e for e in data["sources"] if e["stage"] == stage and reg.sources[e["version"]]["kind"] == "SKILL.md"]
        for e in entries:
            groups.append([request_for(reg, data, e, case) for case, _ in data["inputs"][stage]])
    if verified or structured:
        groups = [g for g in groups if g[0][0]["stage"] == "video"]
        for group in groups:
            for job, req in group:
                if structured:
                    source = reg.sources[job["version"]]
                    body = source["files"][source["path"]]
                    task = dict(data["inputs"]["video"])[job["case"]]
                    req["messages"][1]["content"] = "【技能正文】\n" + body + "\n【正文结束】\n" + STRUCTURED + "\n" + present(task)
                else:
                    req["messages"][0]["content"] += "\n" + HANDOFF
                job["messageHash"] = fingerprint(req)
    if linked:
        groups = [g for g in groups if g[0][0]["stage"] == "join"]
        for group in groups:
            for job, req in group:
                source = reg.sources[job["version"]]
                body = source["files"][source["path"]]
                task = dict(data["inputs"]["join"])[job["case"]]
                req["messages"][1]["content"] = ("【技能正文】\n" + body + "\n【正文结束】\n" + JOIN_GUIDE
                    + GUIDE["join"] + "\n统一输出契约：" + CONTRACTS["join"] + "\n" + present_join(task))
                job["messageHash"] = fingerprint(req)
    spec = dict(mode="local-gguf", dataset=fingerprint(data), model="Qwen3.5-9B-Q4_K_M",
                gguf=WEIGHTS, engine=ENGINE, server=SERVER, slots=2, contextPerSlot=8192,
                protocol="正文全文，不注入附件；无工具；独立单轮", settings=SETTINGS, limits=LIMIT,
                sources={g[0][0]["version"]: reg.sources[g[0][0]["version"]]["name"] for g in groups},
                requests=[job for group in groups for job, _ in group])
    if verified:
        spec["handoff"] = HANDOFF
    if structured:
        spec["handoff"] = STRUCTURED
    if linked:
        spec["handoff"] = JOIN_GUIDE
    return data, spec, groups


class UnixConnection(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__("localhost", timeout=240)
        self.path = path

    def connect(self):
        client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        client.settimeout(self.timeout)
        client.connect(str(self.path))
        self.sock = client


def call(path, req):
    conn = UnixConnection(path)
    try:
        conn.request("POST", "/v1/chat/completions", packed(req), {"Content-Type": "application/json"})
        r = conn.getresponse()
        raw = r.read(2000000)
        if r.status != 200:
            raise ValueError("离线推理返回 HTTP " + str(r.status) + " " + raw[:180].decode(errors="replace"))
        response = parse(raw.decode())
        choice = response["choices"][0]
        if response.get("model") != SETTINGS["model"] or not isinstance(choice["message"].get("content"), str):
            raise ValueError("模型或回包格式不匹配")
        return dict(text=choice["message"]["content"], finish=choice["finish_reason"],
                    usage=response["usage"], runtime=response.get("system_fingerprint"))
    finally:
        conn.close()


def verify(path, trial, job):
    data = parse(path.read_text())
    row = data["row"]
    if row["trial"] != trial or row["job"] != job or fingerprint(row) != data["digest"]:
        raise ValueError("记录与本轮实验不匹配 " + path.name)
    return row


def execute(out, trial, job, generate):
    path = out / (job["messageHash"] + ".json")
    if path.exists():
        return verify(path, trial, job)
    started = monotonic()
    try:
        result = generate()
    except (OSError, ValueError, KeyError, IndexError, http.client.HTTPException) as exc:
        result = dict(error=str(exc)[:320], finish="error")
    row = dict(trial=trial, job=job, response=result, elapsedMs=round((monotonic()-started)*1000))
    with NamedTemporaryFile(dir=out, delete=False) as f:
        f.write(packed(dict(row=row, digest=fingerprint(row))))
    temp = Path(f.name)
    try:
        os.link(temp, path)
    finally:
        temp.unlink()
    return row


def run(server_dir, sock, output, verified=False, structured=False, linked=False, pin=PIN, planner=plan):
    if not sock.is_socket() or sock.stat().st_uid != os.getuid() or sock.parent.stat().st_mode & 0o077:
        raise ValueError("需要本用户专用目录中的 Unix 套接字")
    if file_sha(server_dir / "llama-b12138/llama-server") != SERVER or file_sha(server_dir / "qwen3.5-9b-Q4_K_M.gguf") != WEIGHTS:
        raise ValueError("与固定模型或程序不匹配")
    _, spec, groups = planner(verified, structured, linked, pin)
    trial = fingerprint(spec)
    out = output / trial[:16]
    write_once(out / "manifest.json", spec)
    print(out, flush=True)

    def worker(group):
        for job, req in group:
            r = execute(out, trial, job, lambda: call(sock, req))
            reply = r["response"]
            print(job["stage"], job["case"], job["version"][:9], reply["finish"],
                  reply.get("usage", {}).get("completion_tokens"), r["elapsedMs"], reply.get("error", ""), flush=True)
            if reply["finish"] == "error":
                raise RuntimeError("服务错误，已记录并停止该组")

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(worker, groups))


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--model-dir", required=True, type=Path)
    cli.add_argument("--suite", default=PIN)
    cli.add_argument("--socket", required=True, type=Path)
    cli.add_argument("--out", type=Path, default=HERE / "state" / "local-runs")
    cli.add_argument("--verified-handoff", action="store_true")
    cli.add_argument("--structured", action="store_true")
    cli.add_argument("--linked", action="store_true")
    args = cli.parse_args()
    run(args.model_dir, args.socket, args.out, args.verified_handoff, args.structured, args.linked, args.suite)
