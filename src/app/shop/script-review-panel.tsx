"use client";

import { AgentModelSelect, useAgentModel } from "./agent-model";

import { useEffect, useRef, useState } from "react";
import { modelLabel, platformName } from "@/lib/commerce/ai-catalog";
import { CostPreview } from "./cost-preview";
import { textEstimate } from "@/lib/commerce/cost-estimate";
import { scriptJudgePrompt, reviewSlot, type ShopScriptReview } from "@/lib/commerce/script-review";
import { JUDGE_META } from "@/lib/script-judge";
import { playbooks, type Production } from "@/lib/commerce/storyboard";
import styles from "./workbench.module.css";

const fields = { lineA: "台词 A", lineB: "台词 B", action: "画面动作" };
const tierLabels = { invariant: "重点修改", default: "建议修改", taste: "创意建议" };
export type ReviewState = { id: string; revision: number; pending: boolean };

export function ScriptReviewPanel({ draft, dirty, request, save, onApply, onReviewState, onBusy }: {
  draft: Production; dirty: boolean;
  request: <T>(body?: object, query?: string) => Promise<T>;
  save: () => Promise<Production>; onApply: (result: unknown) => void;
  onReviewState: (state: ReviewState) => void;
  onBusy: (busy: boolean) => void;
}) {
  const suggestions = useRef<HTMLDivElement>(null);
  const {provider,connection,generate}=useAgentModel(request);
  const [history, setHistory] = useState<ShopScriptReview[]>([]);
  const [reported, setReported] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const estimate = connection && textEstimate(connection.provider, connection.model, scriptJudgePrompt(draft), undefined, connection.textRate);
  const current = history.find(item => item.revision === draft.revision);
  const report = history.find(item => item.id === reported) ?? current ?? history[0];
  const currentPending = current?.decidedAt === null && report?.id !== current.id;
  const canDecide = report && report.revision === draft.revision && report.decidedAt === null && !dirty;
  const selectedIds = canDecide ? selected : report?.selected ?? [];

  useEffect(() => {
    let active = true;
    request<ShopScriptReview[]>(undefined, `?scriptReviews=${draft.id}`).then(list => {
      if (!active) return;
      setHistory(list);
      if (list[0]) onReviewState({id:draft.id,revision:list[0].resultRevision ?? list[0].revision,pending:list[0].decidedAt===null});
    }, failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [draft.id, request, onReviewState]);

  function upsert(item: ShopScriptReview) {
    setHistory(items => [item, ...items.filter(old => old.id !== item.id)]);
    setReported(item.id);
    onReviewState({ id: item.projectId, revision: item.resultRevision ?? item.revision, pending: item.decidedAt === null });
  }

  async function perform(work: () => Promise<void>) {
    setPending(true);
    onBusy(true);
    setError("");
    try { await work(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "评审操作失败，请重试"); }
    finally { setPending(false); onBusy(false); }
  }

  function run() {
    void perform(async () => {
      const version = dirty ? await save() : draft;
      const fields={id:version.id,revision:version.revision};
      const result = provider ? await generate<ShopScriptReview>("review",fields)
        : await request<ShopScriptReview>({ action:"run-script-review",...fields });
      if (!result) return;
      setSelected([]);
      upsert(result);
      requestAnimationFrame(() => suggestions.current?.scrollIntoView({ block: "center" }));
    });
  }

  function decide(use: string[]) {
    if (!report || !canDecide) return;
    void perform(async () => {
      const value = await request<{ review: ShopScriptReview; draftResult: { draft: Production } }>({
        action: "decide-script-review", id: draft.id, reviewId: report.id, revision: draft.revision, selected: use,
      });
      upsert(value.review);
      setSelected([]);
      onApply(value.draftResult);
    });
  }

  return <section className={styles.panel} aria-label="脚本评审">
    <div className={styles.jobHeader}>
      <div><h3>脚本评审</h3><p>按节奏、口语、创意、结构和画面检查脚本。你可以选用建议，也可以保留原稿。</p></div>
      <span className={styles.badge}>{provider ? `真实评审 · ${platformName(provider)}` : "本地模拟"}</span>
    </div>
    <div className={styles.toolbar}>
      {draft.shots.length > 0 && <AgentModelSelect disabled={pending} label="评审文字模型" />}
      {provider && !estimate && <p role="alert">请先在「API 与模型」补充文字单价，或使用本地模拟。</p>}
      {provider && current && !dirty && <p>本版已有评审记录。修改并保存脚本后可用 API 评审新版本。</p>}
      <button type="button" disabled={pending || Boolean(provider && (!estimate || (current && !dirty)))} onClick={run}>{dirty ? "保存并评审当前脚本" : "评审当前脚本"}</button>
      {history.length > 0 && <label className={styles.field}>脚本评审记录<select value={report?.id ?? ""} disabled={pending}
        onChange={event => { setReported(event.target.value); setSelected([]); }}>
        {history.map(item => <option value={item.id} key={item.id}>
          脚本版本 {item.revision} · {item.decidedAt === null ? "待确认" : item.selected.length ? `已采用 ${item.selected.length} 条` : "已保留原稿"}
        </option>)}
      </select></label>}
    </div>
    <CostPreview label="本次脚本评审" estimate={estimate} simulation={!provider} />
    {currentPending && <button type="button" onClick={() => { setReported(current.id); setSelected([]); }}>回到待确认的本版评审</button>}
    {pending && <p role="status">正在处理脚本评审…</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {report && <div className={styles.stack}>
      <p>{report.mode === "api" && report.provider ? modelLabel(report.provider,report.model ?? "历史模型") : "本地模拟"} · {report.report.summary} · {new Date(report.created).toLocaleString("zh-CN")}</p>
      {report.decidedAt !== null && <p role="status">
        {report.selected.length ? `已确认改稿，采用 ${report.selected.length} 条建议，保存为脚本版本 ${report.resultRevision}。` : "已确认保留原稿。"}
      </p>}
      {(report.revision !== draft.revision || dirty) && <p>当前显示的是已保存版本的评审记录。要评审最新修改，请重新评审当前脚本。</p>}
      <div ref={suggestions}>
      {report.changes.length > 0 && <div className={styles.stack}>
        <h4>逐段改稿建议</h4>
        {[...report.changes].sort((a, b) => a.beat - b.beat).map(change => <div key={change.id} className={styles.shotAssistant}>
          <label className={styles.inlineField}>
            <input type="checkbox" checked={selectedIds.includes(change.id)} disabled={!canDecide || pending}
              onChange={event => setSelected(items => event.target.checked ? [...items, change.id] : items.filter(id => id !== change.id))} />
            {canDecide ? "采纳" : "采纳记录"} · {playbooks[draft.format].stages[change.beat]} · {fields[change.field]}
          </label>
          <div className={styles.changePair}><p><strong>原稿</strong>{change.before}</p><p><strong>建议</strong>{change.after}</p></div>
        </div>)}
      </div>}
      {canDecide && <div className={styles.toolbar}>
        {report.changes.length > 0 && <button type="button" className={styles.primary} disabled={pending || !selected.length} onClick={() => decide(selected)}>确认采用选中的建议</button>}
        <button type="button" disabled={pending} onClick={() => decide([])}>确认保留原稿</button>
      </div>}
      </div>
      <details key={report.id} open={!report.changes.length || undefined}>
        <summary>查看五个视角的评审意见 · {report.report.verdicts.reduce((n, v) => n + v.issues.length, 0)} 条</summary>
      <div className={styles.grid}>
        {report.report.verdicts.map(verdict => <article className={styles.recipe} key={verdict.judge}>
          <h4>{JUDGE_META[verdict.judge].zh}</h4>
          {verdict.issues.length === 0 ? <p>未发现此类问题。</p> : <ul>{verdict.issues.map((item, index) => {
            const slot = item.shotId && reviewSlot(item.shotId);
            return <li key={index}><strong>{slot ? `${playbooks[draft.format].stages[slot.beat]} · ${verdict.judge === "visual" ? fields.action : fields[slot.field]} · ` : ""}{tierLabels[item.tier]}</strong>
              <p>{item.issue}</p></li>;
          })}</ul>}
        </article>)}
      </div>
      {report.prompt && <details><summary>查看 ClipForge 评审准则和输入</summary><pre>{report.prompt}</pre></details>}
      </details>
    </div>}
  </section>;
}
