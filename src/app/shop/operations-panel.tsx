"use client";

import { useEffect, useState, type FormEvent } from "react";
import { formats, type Account, type Dossier, type Format } from "@/lib/commerce/compiler";
import { analyzeComments, campaignSuggestions, metricColumns, optionalMetricColumns, rankFormats } from "@/lib/commerce/operations";
import type { operationsData } from "@/lib/commerce/operations-store";
import type { Job } from "@/lib/commerce/store";
import styles from "./workbench.module.css";

type Data = ReturnType<typeof operationsData>;
const inputs = [["views","播放量"],["clicks","商品点击"],["orders","订单"],["gmvUsd","GMV（USD）"],["completionPercent","完播率（%）"]] as const;

export function OperationsPanel({ accounts, dossiers, jobs, request, onIdea }: {
  accounts: Account[]; dossiers: Dossier[]; jobs: Job[];
  request: <T>(body?: object | FormData, query?: string) => Promise<T>;
  onIdea: (idea: { skuId: string; accountId?: string; format: Format; hook: string }) => void;
}) {
  const [data, setData] = useState<Data>();
  const [budget, setBudget] = useState(0);
  const [filter, setFilter] = useState("");
  const [skuId, setSkuId] = useState("");
  const [jobId, setJobId] = useState("");
  const [comments, setComments] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { request<Data>(undefined, "?operations=1").then(setData, failure => setError(failure.message)); }, [request]);
  const records = (data?.metrics ?? []).filter(item => !filter || item.accountId === filter);
  const top = rankFormats(records).find(item => item.samples >= 2 && item.conversionRate > 0);
  const suggestions = campaignSuggestions(records, budget);
  const analysis = analyzeComments(comments);
  const current = data?.metrics.find(item => item.jobId === jobId);
  async function submit(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request({ ...values, action });
      setData(await request<Data>(undefined, "?operations=1"));
      setMessage("已保存");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }
  return <>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {message && <p role="status" className={styles.feedback}>{message}</p>}
    <div className={styles.grid}>
      <section className={styles.panel}>
        <h2>视频运营反馈</h2>
        <p>把发布后的数据填回本地成片，用于比较玩法的成交表现。</p>
        <form className={styles.stack} onSubmit={event => void submit(event, "save-metric")}>
          <label className={styles.field}>关联成片<select required name="jobId" value={jobId} onChange={event => setJobId(event.target.value)}>
            <option value="">请选择通过审核的成片</option>{jobs.filter(job => job.status === "approved").map(job =>
              <option key={job.id} value={job.id}>{job.snapshot.production?.title ?? job.snapshot.dossier.name} · {job.id.slice(0, 8)}</option>)}
          </select></label>
          <div key={jobId} className={styles.form}>{inputs.map(([key, label]) => <label className={styles.field} key={key}>{label}
            <input name={key} type="number" required min={0} max={key === "completionPercent" ? 100 : 1e12}
              step={key === "gmvUsd" || key === "completionPercent" ? 0.01 : 1} defaultValue={current?.[key] ?? 0} /></label>)}</div>
          <details key={`extra-${jobId}`}><summary>补充留存与经营指标</summary>
            <div className={styles.form}>{optionalMetricColumns.map((key, i) => <label className={styles.field} key={key}>
              {["3 秒留存（%）", "退款额（USD）", "广告消耗（USD）", "利润（USD，手工）"][i]}
              <input name={key} type="number" step={0.01} min={key === "profitUsd" ? -1e12 : 0}
                max={key === "retention3s" ? 100 : 1e12} defaultValue={current?.[key] ?? ""} />
            </label>)}</div>
          </details>
          <button className={styles.primary} disabled={busy || !jobId}>保存运营数据</button>
          {jobId && <code className={styles.breakable}>{jobId}</code>}
        </form>
        <details><summary>批量导入 CSV</summary>
          <form className={styles.stack} onSubmit={event => void submit(event, "import-metrics")}>
            <label className={styles.field}>粘贴 CSV 或选择文件<textarea name="csv" required maxLength={180000} placeholder={metricColumns.join(",")} /></label>
            <input type="file" aria-label="选择运营 CSV" accept=".csv,text/csv" onChange={event => {
              const file = event.target.files?.[0];
              const box = event.currentTarget.form?.elements.namedItem("csv") as HTMLTextAreaElement | null;
              if (!file || !box) return;
              if (file.size > 540_000) { setError("CSV 文件过大"); return; }
              void file.text().then(value => { if (value.length <= 180000) box.value = value; else setError("CSV 文件过大"); });
            }} />
            <button disabled={busy}>导入运营数据</button>
          </form>
        </details>
        <label className={styles.field}>按账号查看<select value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="">全部账号</option>{accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
        </select></label>
        {rankFormats(records).map(item => <p className={styles.callout} key={item.format}>
          {formats[item.format].label} · {item.samples} 条 · {item.totalOrders} 单 · {(item.conversionRate * 100).toFixed(2)}% 订单／播放
        </p>)}
        {suggestions.length > 0 && <>
          <label className={styles.field}>下一轮试投预算（USD）<input type="number" min={0} step={0.01} value={budget || ""}
            onChange={event => setBudget(Math.max(0, Number(event.target.value) || 0))} /></label>
          <p>按同一数据范围的订单／播放比试算，只纳入至少两条记录且有成交的玩法。建议不会扣款或修改账号预算。</p>
          <ul className={styles.assets}>{suggestions.map(item => <li key={item.format}>
            <strong>{formats[item.format].label} · ${item.budget.toFixed(2)}</strong>
            {item.sample?.hook && <span>实际开场 · {item.sample.hook}</span>}
          </li>)}</ul>
        </>}
        {top && <button onClick={() => {
          const best = records.filter(item => item.format === top.format).sort((a,b) => b.orders - a.orders)[0];
          const sku = dossiers.find(item => item.sku === best.sku);
          onIdea({ accountId: best.accountId, skuId: sku?.id ?? "", format: top.format, hook: best.hook ? `用已录入成片的开场「${best.hook.slice(0,100)}」作为对照，测试一个新的购买疑问。` : `参考已录入的 ${top.samples} 条${formats[top.format].label}数据，测试一个新开场。` });
        }}>带入表现较好的玩法</button>}
      </section>
      <section className={styles.panel}>
        <h2>商品评论与创意</h2>
        <p>按关键词归类，保留评论原话。洞察可用作选题，商品声明仍以 SKU 证据为准。</p>
        <form className={styles.stack} onSubmit={event => void submit(event, "save-comments")}>
          <label className={styles.field}>选择 SKU<select name="skuId" required value={skuId} onChange={event => {
            setSkuId(event.target.value); setComments(data?.research.find(item => item.skuId === event.target.value)?.comments ?? "");
          }}><option value="">请选择</option>{dossiers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</select></label>
          <label className={styles.field}>评论原文（每行一条）<textarea name="comments" maxLength={50000} value={comments} onChange={event => setComments(event.target.value)} /></label>
          <button className={styles.primary} disabled={busy || !skuId}>保存评论</button>
        </form>
        {analysis.count > 0 && <p>共 {analysis.count} 条去重评论</p>}
        {analysis.topics.map(topic => <details key={topic.name}>
          <summary>{topic.name} · {topic.count} 条</summary><p>{topic.hook}</p>
          <ul>{topic.examples.map(example => <li key={example}>{example}</li>)}</ul>
          <button disabled={!skuId} onClick={() => onIdea({ skuId, format: "ugc", hook: topic.hook })}>用这个方向建草稿</button>
        </details>)}
      </section>
    </div>
  </>;
}
