"use client";

import { builtInTextRate, costSources, type TextRate } from "@/lib/commerce/cost-estimate";
import { useEffect, useState, type FormEvent } from "react";
import { Check, ChevronRight, CircleDashed, Pencil } from "lucide-react";
import { ModelPicker } from "./model-picker";
import { canUseCustomText, mediaFor, modelUses, selectedModels } from "@/lib/commerce/model-selection";
import { aiProviders, type ShopAIConnection, type ShopAIModels, type ShopAIProvider } from "@/lib/commerce/ai-catalog";
import styles from "./workbench.module.css";
import { useConfirmAction } from "./action-confirm";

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
    <h2>厂商连接</h2>
    <p>每个平台只需保存一次 Key。点击左侧模型添加到右侧，保存后可在创作时按用途选择。</p>
    <p>账号目录显示厂商返回的可见型号，不保证已开通。带勾的型号已添加。第三方模型沿用当前平台的 Key 和计费。生成前仍需确认费用。</p>
    {error && <p role="alert">{error}</p>}
    {!connections && !error && <p role="status">正在读取本地连接…</p>}
    {connections && <div className={styles.stack}>{connections.map(item =>
      <ProviderCard key={item.provider} initial={item} request={request} onChange={onChange} />)}</div>}
  </section>;
}

function ProviderCard({ initial, request, onChange }: { initial: ShopAIConnection; request: Request; onChange: () => void }) {
  const confirmAction = useConfirmAction();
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
  const [selected,setSelected] = useState(() => selectedModels(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const media = mediaFor(provider);
  const canRead = provider !== "sand" && (provider !== "qwen" || Boolean(workspace.trim()));
  const changedKey = !!key.trim() || workspace.trim() !== (connection.workspace ?? "");
  const rates = { ...connection.directoryRates, ...(!changedKey && catalog?.directoryRates) };
  const custom = !!model.trim() && !modelUses(provider,model.trim(),rates).length;
  const allowManual = !meta.mediaOnly && provider !== "deepseek" && (provider !== "qwen" || !modelUses(provider,connection.model,rates).length);
  const dirty = changedKey || model.trim() !== connection.model ||
    JSON.stringify(selected) !== JSON.stringify(selectedModels(connection)) ||
    rateInput !== (connection.textRate?.input.toString() ?? "") || rateOutput !== (connection.textRate?.output.toString() ?? "")
    || (!!rateInput && currency !== connection.textRate?.currency);

  async function refreshDirectory() {
    setCatalog(await request<ShopAIModels>({ action: "list-ai-models", provider }));
  }

  async function perform(operation: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    setError("");
    try { await operation(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "操作失败，请重试"); }
    finally { setBusy(false); }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      if ((rateInput === "") !== (rateOutput === "")) throw new Error("请同时填写输入和输出单价，或将两项清空");
      const textRate = rateInput === "" ? null : { currency, input: Number(rateInput), output: Number(rateOutput) };
      if (custom && selected.includes(model.trim()) && (!textRate || !canUseCustomText(provider,model.trim()))) {
        throw new Error("自定义文字模型需要有效的型号与单价。也可先从右侧移除该型号。");
      }
      if (model.trim() !== connection.model && !selected.includes(model.trim())) {
        throw new Error("请先加入已选文字模型，或撤销修改后重新选择。");
      }
      const firstText = selected.find(id => modelUses(provider,id,rates).includes("text"));
      const primary = selected.includes(model.trim()) ? model.trim() : firstText ?? meta.defaultModel;
      const saved = await request<ShopAIConnection>({ action: "save-ai-connection", provider, key: key.trim(),
        model: primary, workspace: workspace.trim(), enabledModels: selected, textRate: primary === model.trim() ? textRate : null });
      setConnection(saved);
      setSelected(selectedModels(saved));
      setModel(saved.model);
      setRateInput(saved.textRate?.input.toString() ?? "");
      setRateOutput(saved.textRate?.output.toString() ?? "");
      setKey("");
      setWorkspace(saved.workspace ?? "");
      onChange();
      setMessage(selected.length ? "配置已保存。创作文字已切回免费规则与模板。" : "Key 已保存，尚未启用模型。请从左侧添加后再次保存。");
      if (changedKey) {
        setCatalog(undefined);
        if (canRead) {
          try { await refreshDirectory(); }
          catch (failure) { throw new Error("Key 已保存，读取目录失败。可重试或从预设中选择。" + (failure instanceof Error ? failure.message : "")); }
        }
      }
    });
  }

  const status = dirty ? "dirty" : connection.configured ? "saved" : "empty";
  const StatusIcon = dirty ? Pencil : connection.configured ? Check : CircleDashed;
  return <details className={styles.providerCard} data-status={status}>
    <summary>
      <ChevronRight aria-hidden="true" size={17} className={styles.providerArrow} />
      <span className={styles.providerStatus}>
        <StatusIcon aria-hidden="true" size={15} strokeWidth={2.5} />
        {dirty ? "修改未保存" : connection.configured ? "已保存 Key" : "未配置"}
      </span>
      <span>{meta.label}{connection.configured && <small> · 已选 {selected.length}</small>}</span>
      <span className={styles.providerUses}>{meta.mediaOnly ? "视频" : media ? "文字、识图、生图、编辑、视频" : "文字"}</span>
    </summary>
    <form className={styles.stack} onSubmit={save}>
      <div className={styles.form}>
        <label className={styles.field}>API Key<input type="password" autoComplete="off" maxLength={512} value={key}
          placeholder={connection.configured ? "留空保留已保存的 Key" : "粘贴厂商 API Key"}
          onChange={event => setKey(event.target.value)} disabled={busy} /></label>
        {provider === "qwen" && <label className={styles.field}>北京业务空间 ID（读取目录或使用 HappyWan 时必填）<input value={workspace} maxLength={63}
          placeholder="填写后还可核对账号模型目录" onChange={event => setWorkspace(event.target.value)} disabled={busy} /></label>}
      </div>
      <div className={styles.directoryBar}>
        {canRead ? <>
          <button type="button" disabled={busy || !connection.configured || changedKey}
            onClick={() => void perform(refreshDirectory)}>{catalog ? "刷新账号目录" : "读取账号模型"}</button>
          <small>{changedKey || !connection.configured ? "保存 Key 后自动读取目录，不生成内容。" :
            catalog ? "仅展示厂商返回的可见型号。刷新不会改变已选模型。" : "点击读取该 Key 可见的模型，当前显示工作台预设。"}</small>
        </> : <small>{provider === "sand" ? "此平台仅提供工作台预设，未核验账号权限。" : "填写并保存北京业务空间 ID 后可读取账号目录。当前显示工作台预设。"}</small>}
      </div>
      <ModelPicker rates={rates} key={catalog ? "account" : "local"} catalog={changedKey ? undefined : catalog}
        selected={selected} onChange={setSelected} provider={provider} disabled={busy}
        customId={custom && selected.includes(model.trim()) ? model.trim() : connection.configured ? connection.model : undefined} />
      {!allowManual && connection.textRate && rateInput && <div className={styles.directoryBar}>
        <small>原型号 {connection.model} 使用已保存单价。</small>
        <button type="button" disabled={busy} onClick={() => { setRateInput(""); setRateOutput(""); }}>恢复自动估价</button>
      </div>}
      {allowManual && <details>
        <summary>高级 · 自定义文字接入点{connection.textRate ? "（已保存单价）" : ""}</summary>
        <p>仅限兼容文字接口的型号。自定义接入点可保留一个，请按每百万 Token 填写单价。媒体型号需单独适配。</p>
        <div className={styles.form}>
          <label className={styles.field}>文字模型 ID<input value={model} maxLength={160} disabled={busy} onChange={event => {
            if (custom) setSelected(selected.filter(id => id !== model.trim()));
            setModel(event.target.value); setRateInput(""); setRateOutput("");
          }} /></label>
          <label className={styles.field}>单价币种<select disabled={busy} value={currency} onChange={event => setCurrency(event.target.value as TextRate["currency"])}>
            <option value="CNY">人民币</option><option value="USD">美元</option>
          </select></label>
          <label className={styles.field}>输入单价<input disabled={busy} type="number" min={0} max={100000} step="any" value={rateInput} onChange={event => setRateInput(event.target.value)} /></label>
          <label className={styles.field}>输出单价<input disabled={busy} type="number" min={0} max={100000} step="any" value={rateOutput} onChange={event => setRateOutput(event.target.value)} /></label>
        </div>
        <button type="button" disabled={busy || !model.trim() || selected.includes(model.trim()) || !canUseCustomText(provider,model.trim()) ||
          (!builtInTextRate(provider,model.trim()) && (!rateInput || !rateOutput))}
          onClick={() => setSelected([...selected,model.trim()])}>加入已选文字模型</button>
      </details>}
      <div className={styles.toolbar}>
        <button className={styles.primary} disabled={busy || !dirty || (!connection.configured && !key.trim())}>保存 API 配置</button>
        {dirty && <button type="button" disabled={busy} onClick={() => {
          setSelected(selectedModels(connection));
          setKey(""); setWorkspace(connection.workspace ?? ""); setModel(connection.model);
          setRateInput(connection.textRate?.input.toString() ?? "");
          setRateOutput(connection.textRate?.output.toString() ?? "");
          setCurrency(connection.textRate?.currency ?? "CNY");
          setError(""); setMessage("");
        }}>撤销修改</button>}
        <a href={costSources[provider]} target="_blank" rel="noreferrer">查看厂商价格</a>
        {connection.configured && <button type="button" disabled={busy}
          onClick={() => void (async () => {
            if (!await confirmAction({ title: "移除 API 配置", danger: true, confirmLabel: "移除配置",
              description: `将删除 ${meta.label} 保存在本机的 API Key 和型号配置。已生成的素材、项目和历史任务不会删除，但对应厂商型号会从选择器中隐藏。` })) return;
            await perform(async () => {
              await request({ action: "remove-ai-connection", provider });
              setConnection({ provider, configured: false, model: meta.defaultModel });
              setSelected([]);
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
          })()}>移除配置</button>}
      </div>
      {!dirty && message && <p role="status">{message}</p>}
      {busy && <p role="status">正在处理…</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
