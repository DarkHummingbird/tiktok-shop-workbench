"use client";

import { useEffect, useState } from "react";
import { modelLabel } from "@/lib/commerce/ai-catalog";
import type { projectSpending } from "@/lib/commerce/spending";
import { cny, costSources } from "@/lib/commerce/cost-estimate";
import styles from "./workbench.module.css";

type Ledger = ReturnType<typeof projectSpending>;
const states = { fixture:"模拟", settled:"已核账", calculated:"按用量估算", pending:"待核账", cancelled:"未提交" };
const reserved = (cents: number) => cny(cents * costSources.usdCny / 100);

export function ProjectCosts({ id, request }: { id: string; request: <T>(body?: object, query?: string) => Promise<T> }) {
  const [open, setOpen] = useState(false);
  const [ledger, setLedger] = useState<Ledger>();
  const [error, setError] = useState("");
  const [refresh, reload] = useState(0);
  useEffect(() => {
    if (!open) return;
    let active = true;
    const update = () => reload(n => n + 1);
    window.addEventListener("shop:budget", update);
    request<Ledger>(undefined, "?projectCosts=" + encodeURIComponent(id)).then(data => {
      if (active) { setLedger(data); setError(""); }
    }, e => { if (active) setError(e.message); });
    return () => { active = false; window.removeEventListener("shop:budget", update); };
  }, [request, id, open, refresh]);
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>本项目费用</summary>
    <div className={styles.callout}>
      <div className={styles.jobHeader}><strong>项目直接发生的模型请求</strong>
        <button type="button" onClick={() => reload(n => n + 1)}>刷新费用</button></div>
      {error ? <p role="alert">{error}</p> : !ledger ? <p>正在读取…</p> : <>
        <p>已核账 {cny(ledger.settled)}　按用量估算 {cny(ledger.calculated)}　待核账预留约 {reserved(ledger.reservedCents)}</p>
        {!ledger.rows.length && <p>暂无项目模型费用记录。</p>}
        <div className={styles.historyRows}>{ledger.rows.map(row => <div key={row.id} className={styles.jobHeader}>
          <span title={row.model}>{row.kind} · {modelLabel(row.provider,row.model)} · {new Date(row.created).toLocaleString("zh-CN")}</span>
          <strong>{row.inProgress ? "处理中" : states[row.state]} · {row.actualCny === null ? "预留约 " + reserved(row.cents) : cny(row.actualCny)}</strong>
        </div>)}</div>
      </>}
      <small>模拟不扣费。共享商品图和独立批次不摊入项目。逐镜制作中可按当前模型试算缺少的镜头，预留金额不等于实付。</small>
    </div>
  </details>;
}
