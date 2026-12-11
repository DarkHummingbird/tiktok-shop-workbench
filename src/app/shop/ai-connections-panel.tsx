"use client";

import { costSources, type TextRate } from "@/lib/commerce/cost-estimate";
import { useEffect, useState, type FormEvent } from "react";
import { aiProviders, type ShopAIConnection, type ShopAIModels, type ShopAIProvider } from "@/lib/commerce/ai-catalog";
import styles from "./workbench.module.css";

type Request = <T>(body?: object, query?: string) => Promise<T>;

export function AIConnectionsPanel({ request, onChange }: { request: Request; onChange: () => void }) {
  const [connections, setConnections] = useState<ShopAIConnection[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request<ShopAIConnection[]>(undefined, "?aiConnections=1").then(
      data => { if (active) setConnections(data); },
      failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [request]);
  return <section className={styles.panel}>
    <h2>API 与模型</h2>
    <p>每家厂商使用自己的 API Key。保存 Key 后可查看模型并选定文字模型；Sand AI 仅用于 MAGI-2 视频生成。脚本评审可单次选用厂商，默认仍使用本地模拟。</p>
    <p>查看模型只读目录。选择 API 评审会把当前台词和画面说明发送给该厂商，并可能计费。真实视频生成仍需在镜头制作中逐次确认。</p>
    {error && <p role="alert">{error}</p>}
    {!connections && !error && <p role="status">正在读取本地连接…</p>}
    {connections && <div className={styles.stack}>{connections.map(item =>
      <ProviderCard key={item.provider} initial={item} request={request} onChange={onChange} />)}</div>}
  </section>;
}

function ProviderCard({ initial, request, onChange }: { initial: ShopAIConnection; request: Request; onChange: () => void }) {
  const provider: ShopAIProvider = initial.provider;
  const meta = aiProviders[provider];
  const [connection, setConnection] = useState(initial);
  const [key, setKey] = useState("");
  const [workspace, setWorkspace] = useState(initial.workspace ?? "");
  const [currency, setCurrency] = useState<TextRate["currency"]>(initial.textRate?.currency ?? "CNY");
  const [rateInput, setRateInput] = useState(initial.textRate?.input.toString() ?? "");
  const [rateOutput, setRateOutput] = useState(initial.textRate?.output.toString() ?? "");
  const [model, setModel] = useState(initial.model);
  const [catalog, setCatalog] = useState<ShopAIModels>();
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const models: readonly string[] = catalog?.models ?? meta.models;

  async function perform(operation: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    setError("");
    try { await operation(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "操作失败，请重试"); }
    finally { setBusy(false); }
  }

  function changeModel(value: string) {
    if (value === model) return;
    setModel(value);
    setRateInput(value === connection.model ? connection.textRate?.input.toString() ?? "" : "");
    setRateOutput(value === connection.model ? connection.textRate?.output.toString() ?? "" : "");
    setCurrency(value === connection.model ? connection.textRate?.currency ?? "CNY" : "CNY");
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      if ((rateInput === "") !== (rateOutput === "")) throw new Error("请同时填写输入和输出单价，或将两项清空");
      const textRate = rateInput === "" ? null : { currency, input: Number(rateInput), output: Number(rateOutput) };
      const saved = await request<ShopAIConnection>({ action: "save-ai-connection", provider, key: key.trim(), model: model.trim(), workspace: workspace.trim(), textRate });
      setConnection(saved);
      setModel(saved.model);
      setKey("");
      if (key.trim() || workspace.trim() !== (connection.workspace ?? "")) setCatalog(undefined);
      onChange();
      setMessage("已保存本机配置");
    });
  }

  return <details className={styles.panel}>
    <summary>{meta.label} · {connection.configured ? "已保存 Key" : "未配置"}</summary>
    <form className={styles.stack} onSubmit={save}>
      <div className={styles.form}>
        <label className={styles.field}>API Key<input type="password" autoComplete="off" maxLength={512} value={key}
          placeholder={connection.configured ? "留空保留已保存的 Key" : "粘贴厂商 API Key"}
          onChange={event => setKey(event.target.value)} disabled={busy} /></label>
        {provider === "qwen" && <label className={styles.field}>百炼业务空间 ID（可选）<input value={workspace} maxLength={63}
          placeholder="北京业务空间；填写后可查账号目录" onChange={event => setWorkspace(event.target.value)} disabled={busy} /></label>}
        <label className={styles.field}>{meta.mediaOnly ? "视频模型 ID" : "文字模型 ID"}<input value={model} maxLength={160} placeholder="从列表选，或填写控制台中的模型 ID"
          onChange={event => changeModel(event.target.value)} disabled={busy} /></label>
      </div>
      {meta.mediaOnly ? <p>官方接口当前仅提供 1080p，按 0.08 美元/秒估算。官方平台暂不开放自助充值，实际权限与余额以 Sand AI 控制台为准。<a href={costSources.sand} target="_blank" rel="noreferrer">查看官方价格</a></p>
        : <details open={!!connection.textRate || undefined}>
          <summary>自定义文字单价（可选）</summary>
          <p>按当前模型填写每百万 Token 的单价。换模型会清空未保存的价格。<a href={costSources[provider]} target="_blank" rel="noreferrer">查看厂商价格</a></p>
          <div className={styles.form}>
            <label className={styles.field}>单价币种<select value={currency} onChange={event => setCurrency(event.target.value as TextRate["currency"])}>
              <option value="CNY">人民币</option><option value="USD">美元</option>
            </select></label>
            <label className={styles.field}>输入单价<input type="number" min={0} max={100000} step="any" value={rateInput} onChange={event => setRateInput(event.target.value)} /></label>
            <label className={styles.field}>输出单价<input type="number" min={0} max={100000} step="any" value={rateOutput} onChange={event => setRateOutput(event.target.value)} /></label>
          </div>
        </details>}
      <div className={styles.toolbar}>
        <button className={styles.primary} disabled={busy || (!connection.configured && !key.trim())}>保存 API 配置</button>
        <button type="button" disabled={busy || !connection.configured || Boolean(key.trim()) || workspace.trim() !== (connection.workspace ?? "")} onClick={() => void perform(async () => {
          setCatalog(await request<ShopAIModels>({ action: "list-ai-models", provider }));
        })}>{meta.models.length && !connection.workspace ? "查看预置模型" : "读取账号模型列表"}</button>
        {connection.configured && <button type="button" disabled={busy}
          onClick={() => {
            if (!window.confirm(`移除 ${meta.label} 的本机 API 配置？`)) return;
            void perform(async () => {
              await request({ action: "remove-ai-connection", provider });
              setConnection({ provider, configured: false, model: "" });
              setCatalog(undefined);
              setKey("");
              setModel(meta.defaultModel);
              setRateInput("");
              setRateOutput("");
              setCurrency("CNY");
              setWorkspace("");
              onChange();
              setMessage("已移除本机配置");
            });
          }}>移除配置</button>}
      </div>
      {catalog?.source === "account" && <p role="status">账号目录返回 {catalog.models.length} 个模型 ID。目录可能包含图像、语音或其他模型，文字评审需选支持文本生成的模型。</p>}
      {meta.models.length > 0 && catalog?.source !== "account" && <p>预置 {meta.models.length} 个常用型号。以厂商控制台开通权限为准，也可填写其他模型或推理接入点 ID。</p>}
      {models.length > 0 && <div className={styles.form}>
        <label className={styles.field}>搜索模型<input type="search" value={filter} onChange={event => setFilter(event.target.value)} /></label>
        <label className={styles.field}>从目录选型号<select value={models.includes(model) && model.toLowerCase().includes(filter.trim().toLowerCase()) ? model : ""}
          onChange={event => { if (event.target.value) changeModel(event.target.value); }}>
          <option value="">请选择模型</option>
          {models.filter(id => id.toLowerCase().includes(filter.trim().toLowerCase())).map(id => <option key={id}>{id}</option>)}
        </select></label>
      </div>}
      {message && <p role="status">{message}</p>}
      {busy && <p role="status">正在处理…</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
