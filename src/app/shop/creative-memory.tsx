"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentResponse } from "@/lib/commerce/creation-agent";
import type { ConversationSummary, Preference } from "@/lib/commerce/creative-memory";
import { formats, type Account, type Dossier } from "@/lib/commerce/compiler";
import { useConfirmAction } from "./action-confirm";
import styles from "./workbench.module.css";

type Request = <T>(body?: object, query?: string) => Promise<T>;
const openers = ["按情境展开", "把钩子提前"];
const status: Record<string, string> = { route:"待选玩法", assets:"待补素材", answer:"待补资料", confirm:"待选方案", done:"已建项目" };

export function CreativeHistory({ request, accounts, dossiers, scope, disabled, current, refresh, resume }: {
  request: Request; accounts: Account[]; dossiers: Dossier[]; scope: string; disabled: boolean;
  current?: string; refresh?: number; resume: (id: string) => void;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ConversationSummary[]>();
  const [error, setError] = useState("");
  const [account, setAccount] = useState(scope);
  const [search, setSearch] = useState("");
  const [unfinished, setUnfinished] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    request<ConversationSummary[]>(undefined, "?creativeHistory=1&account=" + encodeURIComponent(scope)).then(data => {
      if (active) { setRows(data); setError(""); }
    }, e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [request, open, scope, current, refresh]);
  const matches = rows?.filter(row => (!account || row.accountId === account) && (!unfinished || !row.projectId)).flatMap(row => {
    const sku = dossiers.find(d => d.id === row.skuId);
    const title = [accounts.find(a => a.id === row.accountId)?.name, sku?.name, sku?.sku, row.format && formats[row.format]?.label].filter(Boolean).join(" · ");
    return (title + " " + row.brief).toLowerCase().includes(search.trim().toLowerCase()) ? [{ row, title }] : [];
  });
  return <details ref={panel} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>历史对话{scope && " · " + accounts.find(item => item.id === scope)?.name}</summary>
    <div className={styles.actions}>
      {!scope && <select aria-label="对话账号" value={account} onChange={e => setAccount(e.target.value)}>
        <option value="">全部账号</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
      <input type="search" aria-label="搜索历史对话" placeholder="搜索商品、SKU 或首句" value={search} onChange={e => setSearch(e.target.value)} />
      <label><input type="checkbox" checked={unfinished} onChange={e => setUnfinished(e.target.checked)} /> 只看未建项目</label>
    </div>
    {error ? <p role="alert">{error}</p> : !matches ? <p>正在读取…</p> : !matches.length ? <p>没有匹配的对话。</p> :
      <div className={styles.historyRows}>{matches.map(({row, title}) => <div key={row.id} className={styles.jobHeader}>
        <div><strong>{title}</strong><p>{row.brief}</p>
          <small>{status[row.step ?? ""] ?? (row.projectId ? "已建项目" : "待继续")} {row.updated && new Date(row.updated).toLocaleString("zh-CN")}</small></div>
        <button type="button" disabled={disabled || current === row.id} onClick={() => {
          if (panel.current) panel.current.open = false;
          resume(row.id);
        }}>{current === row.id ? "当前对话" : "恢复对话"}</button>
      </div>)}</div>}
  </details>;
}

function PreferenceForm({ accountId, skuId, saved, style, request, onChange, busy, setBusy }: {
  accountId: string; skuId: string; saved?: Preference; style?: string;
  request: Request; onChange: (rows: Preference[]) => void; busy: boolean; setBusy: (value: boolean) => void;
}) {
  const [opening, setOpening] = useState(String(saved?.opening ?? ""));
  const [direction, setDirection] = useState(saved?.direction ?? "");
  const [error, setError] = useState("");
  const confirm = useConfirmAction();
  async function update(operation: "save" | "remove" | "toggle") {
    if (operation === "remove" && !await confirm({title:"删除这条创作偏好？", description:"已建项目保持原样。未确认的对话重新读取后使用最新偏好。", confirmLabel:"删除偏好", danger:true})) return;
    setBusy(true);
    setError("");
    try {
      const fields = operation === "save" ? { opening: opening === "" ? null : Number(opening), direction, enabled: 1 }
        : { opening: saved?.opening ?? null, direction: saved?.direction ?? "", enabled: saved?.enabled ? 0 : 1 };
      const rows = await request<Preference[]>({ action:"creative-preference", operation: operation === "remove" ? "remove" : "save",
        accountId, skuId, version:saved?.version ?? "", ...fields });
      onChange(rows);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  const changed = String(saved?.opening ?? "") !== opening || direction !== (saved?.direction ?? "");
  return <div className={styles.memoryForm}>
    <label className={styles.field}>常用开场<select aria-label="常用开场" value={opening} onChange={e => setOpening(e.target.value)} disabled={busy}>
      <option value="">{skuId ? "沿用账号设置" : "不指定"}</option>
      {openers.map((name, i) => <option key={i} value={i}>{name}</option>)}</select></label>
    <label className={styles.field}>首镜拍摄要求<textarea aria-label="首镜拍摄要求" maxLength={100} placeholder="例如用自然光拍细节，保留包装原色" disabled={busy}
      value={direction} onChange={e => setDirection(e.target.value)} /></label>
    {style && !direction && style.length <= 100 && <button type="button" disabled={busy} onClick={() => setDirection(style)}>填入账号画面风格</button>}
    <small>仅写拍摄方法，勿填价格、卖点或私密资料。此处只影响助手新建的脚本，旧项目保持原样。</small>
    {saved && <small>手动保存 · {new Date(saved.updated).toLocaleString("zh-CN")} · {saved.enabled ? "使用中" : "已暂停"}</small>}
    <div className={styles.actions}>
      <button type="button" disabled={busy || !changed || (!direction.trim() && !opening)} onClick={() => void update("save")}>保存并启用</button>
      {saved && <>
        <button type="button" disabled={busy} onClick={() => void update("toggle")}>{saved.enabled ? "暂停偏好" : "启用偏好"}</button>
        <button type="button" disabled={busy} onClick={() => void update("remove")}>删除偏好</button>
      </>}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function AppliedMemory({ result, disabled, request, setBusy, reload, toggle }: {
  result: AgentResponse; disabled: boolean; request: Request; setBusy: (v:boolean) => void; reload: () => void; toggle: () => void;
}) {
  const [specific, setSpecific] = useState(false);
  const { session, applied, memory } = result;
  const skuId = specific ? session.skuId : "";
  const saved = memory.find(row => row.skuId === skuId);
  const scope = (sku?: string) => sku ? "本商品" : "账号";
  return <div className={styles.memory}>
    <strong>本次创作偏好</strong>
    {session.skipPreferences ? <p>本次已跳过，不影响下次创作。</p> : <>
      {applied.opening !== null && <p>{scope(applied.openingSource)} · 优先展示「{openers[applied.opening]}」</p>}
      {applied.direction && <p>{scope(applied.directionSource)} · 首镜采用「{applied.direction}」</p>}
      {!applied.direction && applied.opening === null && <p>未使用长期偏好，仍按本次要求创作。</p>}
    </>}
    {(session.skipPreferences || memory.some(row => row.enabled)) && <button type="button" disabled={disabled} onClick={toggle}>
      {session.skipPreferences ? "本次恢复偏好" : "本次不用偏好"}</button>}
    <details><summary>管理创作偏好</summary>
      <label className={styles.field}>生效范围<select aria-label="生效范围" disabled={disabled} value={skuId} onChange={e => setSpecific(Boolean(e.target.value))}>
        <option value="">本账号 · {result.account.name}</option>
        <option value={session.skuId}>仅本账号的 {result.product.sku}</option>
      </select></label>
      <small>同一项以商品设置优先，空白时沿用账号设置。</small>
      <PreferenceForm key={skuId + ":" + saved?.version} accountId={session.accountId} skuId={skuId} style={result.account.style}
        saved={saved} request={request} busy={disabled} setBusy={setBusy} onChange={reload} />
    </details>
  </div>;
}

export function AccountPreferences({ account, dossiers, request }: { account: Account; dossiers: Dossier[]; request: Request }) {
  const [rows, setRows] = useState<Preference[]>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    request<Preference[]>(undefined, "?preferences=" + account.id).then(value => {
      if (active) { setRows(value); setError(""); }
    }, e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [open, account.id, request]);
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>创作助手偏好 · {account.name}</summary>
    {error && <p role="alert">{error}</p>}
    {rows && ["", ...rows.filter(row => row.skuId).map(row => row.skuId)].map(skuId => {
      const saved = rows.find(row => row.skuId === skuId);
      const product = dossiers.find(d => d.id === skuId);
      return <details key={skuId}><summary>{skuId ? product?.name + " · " + product?.sku : "账号默认"} · {saved ? saved.enabled ? "使用中" : "已暂停" : "未设置"}</summary>
        <PreferenceForm key={saved?.version ?? "new"} accountId={account.id} skuId={skuId} saved={saved} style={account.profile?.style}
          request={request} busy={busy} setBusy={setBusy} onChange={setRows} />
      </details>;
    })}
  </details>;
}
