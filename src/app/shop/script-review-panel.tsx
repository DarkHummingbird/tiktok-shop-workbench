"use client";

import { useEffect, useState } from "react";
import { aiProviders, type ShopAIConnection, type ShopAIProvider } from "@/lib/commerce/ai-catalog";
import { CostPreview } from "./cost-preview";
import { costAmount, textEstimate } from "@/lib/commerce/cost-estimate";
import { scriptJudgePrompt, reviewSlot, type ShopScriptReview } from "@/lib/commerce/script-review";
import { JUDGE_META } from "@/lib/script-judge";
import { playbooks, type Production } from "@/lib/commerce/storyboard";
import styles from "./workbench.module.css";

const fields = { lineA: "台词 A", lineB: "台词 B", action: "画面动作" };
const tierLabels = { invariant: "重点修改", default: "建议修改", taste: "创意建议" };
export type ReviewState = { id: string; revision: number; pending: boolean };

export function ScriptReviewPanel({ draft, dirty, request, save, apiRevision, onApply, onReviewState, onBusy }: {
  draft: Production; dirty: boolean; apiRevision: number;
  request: <T>(body?: object, query?: string) => Promise<T>;
  save: () => Promise<Production>; onApply: (result: unknown) => void;
  onReviewState: (state: ReviewState) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [connections, setConnections] = useState<ShopAIConnection[]>([]);
  const [providerChoice, setProvider] = useState<ShopAIProvider | "">("");
  const [history, setHistory] = useState<ShopScriptReview[]>([]);
  const [reported, setReported] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const provider = connections.some(item => item.provider === providerChoice) ? providerChoice : "";
  const connection = connections.find(item => item.provider === provider);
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
      if (list[0]?.decidedAt === null) onReviewState({ id: draft.id, revision: list[0].revision, pending: true });
    }, failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [draft.id, request, onReviewState]);

  useEffect(() => {
    let active = true;
    request<ShopAIConnection[]>(undefined, "?aiConnections=1").then(items => {
      if (active) setConnections(items.filter(item => item.configured && item.model && !aiProviders[item.provider].mediaOnly));
    }, () => { if (active) setConnections([]); });
    return () => { active = false; };
  }, [request, apiRevision]);

  function upsert(item: ShopScriptReview) {
    setHistory(items => [item, ...items.filter(old => old.id !== item.id)]);
    setReported(item.id);
    onReviewState({ id: item.projectId, revision: item.revision, pending: item.decidedAt === null });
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
    if (provider && !window.confirm(`将把本次台词和画面说明发送给 ${aiProviders[provider].label}。本次费用约 ${costAmount(estimate)}，账单以厂商为准。继续？`)) return;
    void perform(async () => {
      const version = dirty ? await save() : draft;
      const result = await request<ShopScriptReview>({ action: provider ? "run-api-script-review" : "run-script-review", id: version.id, revision: version.revision,
        ...(provider && { provider, confirmed: true }) });
      setSelected([]);
      upsert(result);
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
      <span className={styles.badge}>{report?.mode === "api" && report.provider ? `${aiProviders[report.provider].label} · ${report.model}` : "本地模拟"}</span>
    </div>
    <div className={styles.toolbar}>
      {connections.length > 0 && <label className={styles.field}>本次评审方式<select value={provider} disabled={pending}
        onChange={event => setProvider(event.target.value as ShopAIProvider | "")}>
        <option value="">本地模拟</option>
        {connections.map(item => <option key={item.provider} value={item.provider}>{aiProviders[item.provider].label} · {item.model}</option>)}
      </select></label>}
      {provider && current && !dirty && <p>本版已有评审记录。修改并保存脚本后可用 API 评审新版本。</p>}
      <button type="button" disabled={pending || Boolean(provider && current && !dirty)} onClick={run}>{dirty ? "保存并评审当前脚本" : "评审当前脚本"}</button>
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
      <p>{report.report.summary} · {new Date(report.created).toLocaleString("zh-CN")}</p>
      {report.decidedAt !== null && <p role="status">
        {report.selected.length ? `已确认改稿，采用 ${report.selected.length} 条建议，保存为脚本版本 ${report.resultRevision}。` : "已确认保留原稿。"}
      </p>}
      {(report.revision !== draft.revision || dirty) && <p>当前显示的是已保存版本的评审记录。要评审最新修改，请重新评审当前脚本。</p>}
      <div className={styles.grid}>
        {report.report.verdicts.map(verdict => <article className={styles.recipe} key={verdict.judge}>
          <h4>{JUDGE_META[verdict.judge].zh}</h4>
          {verdict.issues.length === 0 ? <p>本地规则未发现此类问题。</p> : <ul>{verdict.issues.map((item, index) => {
            const slot = item.shotId && reviewSlot(item.shotId);
            return <li key={index}><strong>{slot ? `${playbooks[draft.format].stages[slot.beat]} · ${verdict.judge === "visual" ? fields.action : fields[slot.field]} · ` : ""}{tierLabels[item.tier]}</strong>
              <p>{item.issue}</p></li>;
          })}</ul>}
        </article>)}
      </div>
      {report.prompt && <details><summary>查看 ClipForge 评审准则和输入</summary><pre>{report.prompt}</pre></details>}
      {report.changes.length > 0 && <div className={styles.stack}>
        <h4>逐段改稿建议</h4>
        {report.changes.map(change => <div key={change.id} className={styles.shotAssistant}>
          <label className={styles.inlineField}>
            <input type="checkbox" checked={selectedIds.includes(change.id)} disabled={!canDecide || pending}
              onChange={event => setSelected(items => event.target.checked ? [...items, change.id] : items.filter(id => id !== change.id))} />
            {canDecide ? "采纳" : "采纳记录"} · {playbooks[draft.format].stages[change.beat]} · {fields[change.field]}
          </label>
          <p>原稿　{change.before}</p><p>建议　{change.after}</p>
        </div>)}
      </div>}
      {canDecide && <div className={styles.toolbar}>
        {report.changes.length > 0 && <button type="button" className={styles.primary} disabled={pending || !selected.length} onClick={() => decide(selected)}>确认采用选中的建议</button>}
        <button type="button" disabled={pending} onClick={() => decide([])}>确认保留原稿</button>
      </div>}
    </div>}
  </section>;
}
