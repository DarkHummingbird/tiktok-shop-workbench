"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { addressedShot, type Production, type Shot } from "@/lib/commerce/storyboard";
import type { ShotConversation } from "@/lib/commerce/shot-conversation";
import { SkillHistory } from "./skill-history";
import styles from "./workbench.module.css";

const framingNames: Record<string, string> = { fit: "完整保留", crop: "居中裁切", blur: "模糊背景" };
function describe(label: string, value: string) {
  if (label === "构图" && Object.hasOwn(framingNames, value)) return framingNames[value];
  return value || "（空）";
}

type Result = { thread: ShotConversation; draftResult?: unknown };

export function ShotAssistant({ draft, shot, busy, dirty, request, onApply, open, onTarget }: {
  draft: Production; shot: Shot; dirty: boolean; busy: boolean;
  request: <T>(body?: object, query?: string) => Promise<T>; onApply: (result: unknown) => void;
  open: boolean; onTarget: (id: string) => void;
}) {
  const [input, setInput] = useState("");
  const [thread, setThread] = useState<ShotConversation>();
  const [failure, setFailure] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const number = draft.shots.findIndex(item => item.id === shot.id) + 1;

  const proposal = useRef<HTMLDivElement>(null);
  const chat = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (chat.current) chat.current.scrollTop = chat.current.scrollHeight;
    if (thread?.proposal) proposal.current?.scrollIntoView({ block: "nearest" });
  }, [thread]);

  async function send(command: "resume" | "send" | "confirm" | "discard", text = input) {
    setWaiting(true);
    setFailure("");
    try {
      const address = command === "send" ? addressedShot(text.trim()) : undefined;
      const target = address ? draft.shots[address.ordinal - 1] : shot;
      if (!target) throw new Error("这个项目没有你指定的镜头");
      const payload = { action: "shot-conversation", id: draft.id, revision: draft.revision, shotId: target.id };
      const version = target.id === shot.id ? thread?.version ?? 0
        : (await request<Result>({ ...payload, command: "resume", version: 0 })).thread.version;
      const value = await request<Result>({ ...payload, command, version, text });
      if (target.id !== shot.id) { onTarget(target.id); return; }
      setThread(value.thread);
      if (command === "send") setInput("");
      if (value.draftResult) onApply(value.draftResult);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "无法处理镜头修改");
    } finally {
      setRefresh(value => value + 1);
      setWaiting(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send("send");
  }

  return <details className={styles.shotAssistant} open={open || undefined} onToggle={event => {
    if (event.currentTarget.open && !thread && !waiting) void send("resume");
  }}>
    <summary>和创作助手修改镜头 {number}</summary>
    <p>本地模拟。可以继续追问或给反馈，确认后才会改分镜。</p>
    {dirty && <p>请先保存手动修改，再使用创作助手。</p>}
    {!!thread?.messages.length && <ol ref={chat} className={styles.chat} aria-label="逐镜改稿对话">{thread.messages.map((turn, index) =>
      <li key={index} data-role={turn.role}><strong>{turn.role === "operator" ? "你" : "创作助手"}</strong><p>{turn.text}</p></li>
    )}</ol>}
    {!!thread?.choices?.length && <div className={styles.actions}>
      {thread.choices.map(choice => <button key={choice} type="button" disabled={busy || dirty || waiting || Boolean(input.trim())}
        onClick={() => void send("send", choice)}>{choice}</button>)}
    </div>}
    {!!thread?.proposal?.changes.length && <div ref={proposal}>
      {thread.proposal.changes.map(change => <div className={styles.callout} key={change.label}>
        <strong>{change.label}</strong>
        <p>当前 · {describe(change.label, change.before)}</p>
        <p>建议 · {describe(change.label, change.after)}</p>
      </div>)}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} disabled={busy || dirty || waiting || Boolean(input.trim())} onClick={() => void send("confirm")}>确认修改本镜</button>
        <button type="button" disabled={busy || dirty || waiting} onClick={() => void send("discard")}>保留原镜头</button>
      </div>
    </div>}
    <form onSubmit={submit} className={styles.stack}>
      <label className={styles.field}>想怎么改这个镜头？
        <textarea value={input} maxLength={600} onChange={event => setInput(event.target.value)}
          disabled={busy || dirty || waiting || !thread} placeholder={`例如：第 ${number} 镜更有高级感`} />
      </label>
      <div><button disabled={busy || dirty || waiting || !thread || !input.trim()}>{waiting ? "正在处理…" : "发送修改意见"}</button></div>
    </form>
    {failure && <p role="alert" className={styles.error}>{failure} <button disabled={waiting} onClick={() => void send("resume")}>重新读取对话</button></p>}
    <SkillHistory scope={draft.id} request={request} refresh={refresh} />
  </details>;
}
