"use client";

import { useEffect, useState, type FormEvent } from "react";
import { formats, type Account, type Dossier, type Format } from "@/lib/commerce/compiler";
import { useConfirmAction } from "./action-confirm";
import { analyzeComments, campaignSuggestions, metricColumns, optionalMetricColumns, parseMetricsCsv, rankFormats } from "@/lib/commerce/operations";
import type { operationsData } from "@/lib/commerce/operations-store";
import styles from "./workbench.module.css";

type Data = ReturnType<typeof operationsData>;
const inputs = [["views","播放量"],["clicks","商品点击"],["orders","订单"],["gmvUsd","GMV（USD）"],["completionPercent","完播率（%）"]] as const;

export function OperationsPanel({ accounts, dossiers, scope, selection, select, review, addProduct, request, onIdea }: {
  selection: string; select: (id: string) => void;
  accounts: Account[]; dossiers: Dossier[]; scope: string; review: (id?: string) => void; addProduct: () => void;
  request: <T>(body?: object | FormData, query?: string) => Promise<T>;
  onIdea: (idea: { skuId: string; accountId?: string; format: Format; hook: string }) => void;
}) {
  const [data, setData] = useState<Data>();
  const [budget, setBudget] = useState(0);
  const [commentDraft, setCommentDraft] = useState<{ skuId: string; text: string }>();
  const confirm = useConfirmAction();
  const [importVersion, setImportVersion] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { request<Data>(undefined, "?operations=1").then(setData, failure => setError(failure.message)); }, [request]);
  const approved = (data?.approved ?? []).filter(item => !scope || item.accountId === scope);
  const selected = approved.find(item => item.id === selection);
  const jobId = selected?.id ?? "";
  const skuId = commentDraft?.skuId ?? dossiers.find(item => item.id === selected?.skuId)?.id ?? "";
  const savedComments = data?.research.find(item => item.skuId === skuId)?.comments ?? "";
  const comments = commentDraft?.text ?? savedComments;
  const records = (data?.metrics ?? []).filter(item => !scope || item.accountId === scope);
  const suggestions = campaignSuggestions(records, budget);
  const sample = suggestions[0]?.sample;
  const analysis = analyzeComments(comments);
  const commentsDirty = comments !== savedComments;
  const current = data?.metrics.find(item => item.jobId === jobId);
  async function submit(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (action === "import-metrics") {
        const rows = parseMetricsCsv(String(values.csv));
        const owners = new Map(data?.approved.map(job => [job.id, job.accountId]));
        const existing = new Set(data?.metrics.map(row => row.jobId));
        const missing = rows.filter(row => !owners.has(row.jobId));
        if (missing.length) throw new Error(`有 ${missing.length} 条成片不存在或未通过审核，请核对编号后重试。`);
        const outside = rows.filter(row => scope && owners.get(row.jobId) !== scope).length;
        const overwrite = rows.filter(row => existing.has(row.jobId)).length;
        if (!await confirm({ title: "核对运营数据导入范围", confirmLabel: "确认导入", danger: !!outside || !!overwrite,
          description: `共 ${rows.length} 条，覆盖 ${overwrite} 条已有记录。${outside ? "其中 " + outside + " 条属于当前筛选以外的账号。" : ""}导入后将重新加载表单，请先保存尚未提交的修改。` })) return;
      }
      await request({ ...values, action });
      setData(await request<Data>(undefined, "?operations=1"));
      if (action === "import-metrics") setImportVersion(n => n + 1);
      setMessage(action === "save-comments" ? "商品评论已保存" : action === "import-metrics" ? "已导入运营数据" : "已保存成片运营数据");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }
  return <>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {message && <p role="status" className={styles.feedback}>{message}</p>}
    {!data && !error && <p role="status">正在读取运营数据…</p>}
    {data && <div className={styles.grid}>
      <section className={styles.panel}>
        <h2>视频运营反馈</h2>
        <p>把发布后的数据填回本地成片，用于比较玩法的成交表现。</p>
        {!approved.length ? <div className={styles.stack}>
          <p>{scope ? "当前账号还没有审核通过的成片。" : "还没有审核通过的成片。"}</p>
          <button onClick={() => review()}>查看审核与交付</button>
        </div> : <form className={styles.stack} onSubmit={event => void submit(event, "save-metric")}>
          <label className={styles.field}>关联成片<select required name="jobId" value={jobId} disabled={busy} onChange={event => { if (commentsDirty && !window.confirm("切换成片也会切换商品。放弃未保存的评论？")) return;
            setCommentDraft(undefined); select(event.target.value); setMessage(""); }}>
            <option value="">请选择通过审核的成片</option>{approved.map(job =>
              <option key={job.id} value={job.id}>{accounts.find(item => item.id === job.accountId)?.name} · {job.title} · {job.sku} · {job.id.slice(0, 8)}</option>)}
          </select></label>
          {selection && !jobId && <p className={styles.sample}>本条成片不在当前账号的已通过列表中，请核对账号或审核状态。</p>}
          {jobId && <div key={jobId + ":" + importVersion} className={styles.stack}>
            <div className={styles.toolbar}><span>{current ? "已录入，保存将更新本条数据" : "待录入"}</span>
              <button type="button" onClick={() => review(jobId)}>查看对应送审版本</button></div>
            <div className={styles.form}>{inputs.map(([key, label]) => <label className={styles.field} key={key}>{label}
              <input name={key} type="number" required min={0} max={key === "completionPercent" ? 100 : 1e12}
                step={key === "gmvUsd" || key === "completionPercent" ? 0.01 : 1} defaultValue={current?.[key] ?? 0} /></label>)}</div>
            <details><summary>补充留存与经营指标</summary>
              <div className={styles.form}>{optionalMetricColumns.map((key, i) => <label className={styles.field} key={key}>
                {["3 秒留存（%）", "退款额（USD）", "广告消耗（USD）", "利润（USD，手工）"][i]}
                <input name={key} type="number" step={0.01} min={key === "profitUsd" ? -1e12 : 0}
                  max={key === "retention3s" ? 100 : 1e12} defaultValue={current?.[key] ?? ""} />
              </label>)}</div>
            </details>
            <button className={styles.primary} disabled={busy}>保存运营数据</button>
            <details><summary>查看 CSV 使用的成片编号</summary><code className={styles.breakable}>{jobId}</code></details>
          </div>}
        </form>}
        {data.approved.length > 0 && <details><summary>批量导入 CSV</summary>
          <p>按文件中的成片编号导入所有账号的数据，不受页面筛选限制。同一成片会覆盖原记录。</p>
          <form key={importVersion} className={styles.stack} onSubmit={event => void submit(event, "import-metrics")}>
            <label className={styles.field}>粘贴 CSV 或选择文件<textarea name="csv" required maxLength={180000} placeholder={metricColumns.join(",")} /></label>
            <input type="file" aria-label="选择运营 CSV" accept=".csv,text/csv" onChange={event => {
              const file = event.target.files?.[0];
              const box = event.currentTarget.form?.elements.namedItem("csv") as HTMLTextAreaElement | null;
              if (!file || !box) return;
              box.value = "";
              if (file.size > 540_000) { setError("CSV 文件过大"); return; }
              const input = event.currentTarget;
              void file.text().then(value => { if (input.files?.[0] !== file) return; if (value.length <= 180000) box.value = value; else setError("CSV 文件过大"); });
            }} />
            <button disabled={busy}>导入运营数据</button>
          </form>
        </details>}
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
        {sample?.skuId && dossiers.some(item => item.id === sample.skuId) && <button onClick={() => onIdea({
          accountId: sample.accountId, skuId: sample.skuId!, format: sample.format,
          hook: sample.hook ? `用已录入成片的开场「${sample.hook.slice(0,100)}」作为对照，测试一个新的购买疑问。` : `参考${formats[sample.format].label}的成交表现，测试一个新开场。`,
        })}>用「{sample.title}」作对照，去视频策划</button>}
      </section>
      <section className={styles.panel}>
        <h2>商品评论与创意</h2>
        <p>评论按商品共享，可带入视频策划。商品卖点仍以已核实的资料为准。</p>
        {!dossiers.length ? <button onClick={addProduct}>去商品库添加商品</button> :
        <form className={styles.stack} onSubmit={event => void submit(event, "save-comments")}>
          <label className={styles.field}>选择商品<select name="skuId" required disabled={busy} value={skuId} onChange={event => {
            if (commentsDirty && !window.confirm("有未保存的评论，放弃修改并切换商品？")) return;
            setMessage(""); setCommentDraft({ skuId: event.target.value, text: data.research.find(item => item.skuId === event.target.value)?.comments ?? "" });
          }}><option value="">请选择</option>{dossiers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</select></label>
          <label className={styles.field}>评论原文（每行一条）<textarea name="comments" disabled={!skuId || busy} maxLength={50000} value={comments} onChange={event => setCommentDraft({ skuId, text: event.target.value })} /></label>
          <button className={styles.primary} disabled={busy || !skuId || !commentsDirty}>保存评论</button>
        </form>}
        {selected && skuId && selected.skuId !== skuId && <p className={styles.sample}>评论商品与左侧成片不同，评论将保存到右侧所选商品。</p>}
        {commentsDirty && <p>先保存评论，即可将下方的购买疑问带入视频策划。</p>}
        {analysis.count > 0 && <p>共 {analysis.count} 条去重评论</p>}
        {analysis.topics.map(topic => <details key={topic.name}>
          <summary>{topic.name} · {topic.count} 条</summary><p>{topic.hook}</p>
          <ul>{topic.examples.map(example => <li key={example}>{example}</li>)}</ul>
          <button disabled={!skuId || commentsDirty || busy} onClick={() => onIdea({ skuId, format: "ugc", hook: topic.hook })}>带入视频策划</button>
        </details>)}
      </section>
    </div>}
  </>;
}
