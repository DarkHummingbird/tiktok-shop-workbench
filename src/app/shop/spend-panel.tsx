"use client";

import { useEffect, useState } from "react";
import { modelLabel } from "@/lib/commerce/ai-catalog";
import type { Spend } from "@/lib/commerce/spending";
import type { workspace } from "@/lib/commerce/store";
import { budgetLimits, ledgerFen, maxBudgetFen } from "@/lib/commerce/budget";
import { cny } from "@/lib/commerce/cost-estimate";
import { useConfirmAction } from "./action-confirm";
import styles from "./workbench.module.css";

type Data = ReturnType<typeof workspace>;
const states = { fixture: "模拟回包", pending: "待对账", calculated: "按用量计算", settled: "已核账", cancelled: "未提交" };
const yuan = (cents: number) => cny(ledgerFen(cents) / 100);

function BudgetForm({ account, busy, cancel, save }: {
  account: Data["accounts"][number]; busy: boolean; cancel: () => void;
  save: (limits: { capFen: number; jobCapFen: number; previousCapFen: number; previousJobCapFen: number }) => void;
}) {
  const [original] = useState(() => budgetLimits(account));
  const [cap, setCap] = useState((original.capFen / 100).toFixed(2));
  const [single, setSingle] = useState((original.jobCapFen / 100).toFixed(2));
  const capFen = Math.round(Number(cap) * 100);
  const jobCapFen = Math.round(Number(single) * 100);
  const remaining = capFen - ledgerFen(account.committed);
  return <form className={styles.stack} onSubmit={event => {
    event.preventDefault();
    save({ previousCapFen: original.capFen, previousJobCapFen: original.jobCapFen, capFen, jobCapFen });
  }}>
    <div className={styles.budgetInputs}><div>
    <label className={styles.field}>累计预算（人民币元）
      <input name="cap" type="number" required min="0" max={maxBudgetFen / 100} step="0.01" value={cap} disabled={busy} onChange={e => setCap(e.target.value)} />
    </label>
    <small>{remaining < 0 ? "低于已占用金额，已有记录和预留仍会保留" : capFen === 0 ? "填 0 会暂停该账号的付费生成" : "调整后可用约 " + cny(remaining / 100)}</small>
    </div><div>
    <label className={styles.field}>单次预估上限（人民币元）
      <input name="jobCap" type="number" required min="0" max={maxBudgetFen / 100} step="0.01" value={single} disabled={busy} onChange={e => setSingle(e.target.value)} />
    </label>
    <small>{jobCapFen ? "每次请求均受累计预算和单次上限限制" : "填 0 表示只受累计预算限制"}</small>
    </div></div>
    <div className={styles.actions}><button disabled={busy} className={styles.primary}>保存预算</button>
      <button type="button" disabled={busy} onClick={cancel}>取消</button></div>
  </form>;
}

export function SpendPanel({ scope, request, refresh, review, budgetId, editBudget, addAccount }: {
  budgetId: string;
  addAccount: () => void;
  editBudget: (id: string) => void;
  scope: string; request: <T>(body?: object, query?: string) => Promise<T>; refresh: (data: Data) => void;
  review: (id: string) => void;
}) {
  const [result, setResult] = useState<{ data: Data; lines: Spend[] }>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const confirm = useConfirmAction();
  useEffect(() => {
    let active = true;
    request<{data: Data; lines: Spend[]}>(undefined, "?ledger=1").then(value => {
      if (active) { setResult(value); refresh(value.data); setError(""); }
    }, failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [request, reload, refresh]);
  const lines = result?.lines.filter(row => !scope || row.accountId === scope) ?? [];
  const jobs = result?.data.jobs.filter(job => job.mode === "atlas" && (!scope || job.accountId === scope)) ?? [];
  const pending = lines.filter(row => row.state === "pending" && !row.inProgress);
  return <section className={styles.panel}>
    <div className={styles.jobHeader}><h2>账号预算</h2>
      <div className={styles.actions}>
        <button disabled={busy} onClick={() => { editBudget(""); setMessage(""); setReload(n => n + 1); }}>刷新费用</button>
        <a className={styles.button} href={"/api/shop?costs=1&account=" + encodeURIComponent(scope)}>导出费用记录</a>
      </div>
    </div>
    {message && <p role="status" className={styles.feedback}>{message}</p>}
    {!result && !error && <p role="status">正在读取预算与费用…</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <p>预算按人民币填写。每次请求按预估上限预留，换算取整后可能略高于报价。结果未知时保留预留金额，请先核对厂商账单。</p>
    {result && !result.data.accounts.length && <div className={styles.actions}>
      <p>先创建账号，再为它设置累计预算和单次上限。</p>
      <button onClick={addAccount}>去账号设置</button>
    </div>}
    <div className={styles.recipeGrid}>{result?.data.accounts.filter(a => !scope || scope === a.id).map(a => {
      const { capFen, jobCapFen } = budgetLimits(a);
      const balance = capFen - ledgerFen(a.committed);
      return <article key={a.id} className={styles.job}><strong>{a.name}</strong>
        <p>已占用约 {yuan(a.committed)} / {cny(capFen / 100)}</p>
        <strong>{balance < 0 ? "超出约 " : "可用约 "}{cny(Math.abs(balance) / 100)}</strong>
        <p>{jobCapFen ? "单次上限 " + cny(jobCapFen / 100) : "单次仅受累计预算限制"}</p>
        {budgetId === a.id ? <BudgetForm account={a} busy={busy} cancel={() => editBudget("")} save={async limits => {
          setBusy(true); setError(""); setMessage("");
          try {
            await request({ action: "account-budget", id: a.id, ...limits });
            editBudget(""); setMessage(a.name + " 的预算已更新"); setReload(n => n + 1);
          } catch (e) { setError(e instanceof Error ? e.message : "保存未完成，请刷新费用核对"); }
          finally { setBusy(false); }
        }} /> : <button type="button" disabled={busy || !!budgetId} onClick={() => { setMessage(""); editBudget(a.id); }}>调整账号预算</button>}
      </article>;
    })}</div>
    <h3>模型请求 · {pending.length} 笔待对账 · {lines.filter(row => !row.inProgress && row.state === "calculated").length} 笔按用量估算</h3>
    <p>仅记录启用本账本后的模型请求。模拟报价用于比较，不占预算。本地合成和历史批次可在导出文件中查看。</p>
    {result && !lines.length && <p>当前范围没有模型请求。</p>}
    {lines.map(row => <article key={row.id} className={styles.ledgerRow}>
      <div><strong>{row.kind} · {row.inProgress ? "任务处理中" : states[row.state]}</strong>
        <p>{result?.data.accounts.find(a => a.id === row.accountId)?.name ?? "共享"} {row.skuId && " · " + (result?.data.dossiers.find(d => d.id === row.skuId)?.sku ?? "历史商品")}</p>
        <small>{new Date(row.created).toLocaleString("zh-CN")}</small></div>
      <div><strong title={row.model}>{modelLabel(row.provider,row.model)}</strong><p>{row.estimateCny === null ? "未报价" : "预估上限 " + cny(row.estimateCny)}</p>
        <small>{row.id}</small></div>
      <div><strong>{row.actualCny === null ? "预留约 " + yuan(row.cents) : (row.state === "fixture" ? "不占预算 " : row.state === "settled" ? "实付 " : "") + cny(row.actualCny)}</strong>
        {!row.inProgress && (row.state === "pending" || row.state === "calculated") && <form className={styles.actions} onSubmit={async event => {
          event.preventDefault();
          const fen = Math.round(Number(new FormData(event.currentTarget).get("amount")) * 100);
          if (!await confirm({ title: "核对实付", description: (result?.data.accounts.find(a => a.id === row.accountId)?.name ?? "共享") + " · " + row.kind + " · " + modelLabel(row.provider,row.model) + "，厂商账单实付 " + cny(fen / 100) + "。确认后将更新预算占用且不能重复记账。", confirmLabel: "确认记账" })) return;
          setBusy(true); setMessage("");
          try { await request({ action: "settle-spend", id: row.id, fen, confirmed: true }); setMessage("已核账，实付 " + cny(fen / 100)); setReload(n => n + 1); }
          catch (e) { setError(e instanceof Error ? e.message : "请刷新后核对"); }
          finally { setBusy(false); }
        }}><input type="number" name="amount" required min="0" max="1000000" step="0.01" placeholder="实付元" aria-label="账单实付人民币" />
          <button disabled={busy}>核账</button></form>}
      </div>
    </article>)}
    {!!jobs.length && <h3>历史批次</h3>}
    {jobs.map(job => <div key={job.id} className={styles.ledgerRow}>
      <strong>{job.snapshot.account.name} · {job.snapshot.dossier.sku}</strong>
      <span>{job.actual === null ? "预留约 " + yuan(job.quoted) : "实付约 " + yuan(job.actual)}</span>
      <button onClick={() => review(job.id)}>查看原任务与账单</button>
    </div>)}
  </section>;
}
