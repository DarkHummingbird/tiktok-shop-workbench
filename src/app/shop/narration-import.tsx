"use client";

import { useState } from "react";
import { playbooks, type Beat, type Production } from "@/lib/commerce/storyboard";
import { planNarration } from "@/lib/commerce/narration";
import type { LegacyScript } from "@/lib/commerce/legacy-scripts";
import styles from "./workbench.module.css";

export function NarrationImport({ draft, request, apply, pending }: {
  draft: Production; request: <T>(body?: object, query?: string) => Promise<T>;
  apply: (script: Beat[]) => void; pending: boolean;
}) {
  const [target, setTarget] = useState<"lineA" | "lineB">("lineA");
  const [text, setText] = useState("");
  const [options, setOptions] = useState<LegacyScript[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [undo, setUndo] = useState<{ before: Beat[]; after: string }>();
  const plan = planNarration(text, draft.script.length);
  const limit = target === "lineA" ? 1400 : 600;
  const valid = text.trim() && plan.every(p => p.line.length <= limit)
    && plan.some(({ line }, i) => line && draft.script[i][target] !== line);
  async function read(id?: string) {
    setLoading(true);
    setError("");
    try {
      if (!id) {
        const list = await request<LegacyScript[]>(undefined, "?legacyScripts=1");
        setOptions(list);
        if (!list.length) setError("当前数据目录下没有旧脚本，可以直接粘贴。");
      } else {
        const result = await request<{ text: string; skipped: number }>(undefined, "?legacyScript=" + encodeURIComponent(id));
        if (!result.text) return setError("该版没有口播台词，请选其他版本。");
        setText(result.text);
        setNotice(result.skipped ? "已跳过 " + result.skipped + " 个没有口播的镜头，请核对段落。" : "");
      }
    } catch {
      setError("旧脚本暂时无法读取，仍可粘贴文案。");
    } finally { setLoading(false); }
  }
  return <details className={styles.panel}>
    <summary>导入已有台词 · 粘贴或选旧项目</summary>
    <p>只替换指定角色的台词。画面、商品资料、时长和单独改过的镜头台词均保留。请核实卖点后重新评审。</p>
    <div className={styles.toolbar}>
      <button type="button" disabled={loading} onClick={() => void read()}>查看旧项目脚本</button>
      {!!options?.length && <label className={styles.field}>旧项目与版本
        <select disabled={loading || !!text} value="" onChange={event => void read(event.target.value)}>
          <option value="">{text ? "清空待导入文案后可重新选择" : "选择脚本，只读取口播"}</option>
          {options.map(s => <option key={s.id} value={s.id}>{s.project} · 第 {s.version} 版 {s.title} {s.selected ? "（原选用）" : ""}</option>)}
        </select>
      </label>}
      <label className={styles.field}>替换对象<select value={target} onChange={event => setTarget(event.target.value as typeof target)}>
        <option value="lineA">主角 / 角色 A</option><option value="lineB">第二人 / 角色 B</option>
      </select></label>
    </div>
    {error && <p role="alert">{error}</p>}
    <label className={styles.field}>待导入文案<textarea value={text} disabled={loading} rows={4}
      placeholder={"建议每段一行，共 " + draft.script.length + " 段。多余行会合并，缺少的段落保留原稿。"}
      onChange={event => { setText(event.target.value); setNotice(""); }} /></label>
    {text && <>
      <div className={styles.scriptGrid}>{plan.map(({ line, seconds }, i) => <article key={i} className={styles.job}>
        <strong>{playbooks[draft.format].stages[i]}</strong>
        <p>原稿 · {draft.script[i][target] || "无台词"}</p>
        <p>{line ? "拟用 · " + line : "保留原稿"}</p>
        {line.length > limit ? <p role="alert">请缩短到 {limit} 字以内</p> :
          !!line && <small>口播粗估 {seconds === 15 ? "15 秒或更长" : seconds + " 秒"}</small>}
      </article>)}</div>
      {pending && <p>请先处理当前脚本的评审意见。</p>}
      <div className={styles.actions}>
        <button className={styles.primary} type="button" disabled={!valid || pending || loading} onClick={() => {
          const script = draft.script.map((beat, i) => plan[i].line ? { ...beat, [target]: plan[i].line } : beat);
          setUndo({ before: draft.script, after: JSON.stringify(script) });
          apply(script);
          setText("");
          setNotice("已带入当前草稿。请核对台词和时长，再做脚本评审。");
        }}>确认替换台词</button>
        <button type="button" onClick={() => { setText(""); setNotice(""); }}>清空待导入文案</button>
      </div>
    </>}
    {notice && <p role="status">{notice}</p>}
    {undo?.after === JSON.stringify(draft.script) && <button type="button" disabled={pending} onClick={() => {
      apply(undo.before); setUndo(undefined); setNotice("已还原导入前的台词。");
    }}>撤销本次导入</button>}
  </details>;
}
