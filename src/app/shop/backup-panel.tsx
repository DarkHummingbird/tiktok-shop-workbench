"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./workbench.module.css";
import type { Diagnostic } from "@/lib/commerce/diagnostics";
import { useConfirmAction } from "./action-confirm";

type BackupStatus = { active: string; pending: string; copies: { id: string; created: string }[] };

export function BackupPanel() {
  const confirmAction = useConfirmAction();
  const [status, setStatus] = useState<BackupStatus>();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>();
  const api = "/api/shop";

  async function fetchStatus() {
    const response = await fetch(api + "?backupStatus=1");
    if (!response.ok) throw new Error("无法读取恢复副本");
    return response.json() as Promise<BackupStatus>;
  }

  useEffect(() => {
    let active = true;
    fetchStatus().then(result => { if (active) setStatus(result); }, failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, []);

  const input = useRef<HTMLInputElement>(null);
  const [created, setCreated] = useState("");
  const label = (id: string) => {
    if (!id) return "原工作台";
    const copy = status?.copies.find(item => item.id === id);
    return "恢复副本 " + (copy ? new Date(copy.created).toLocaleString("zh-CN") + " · " : "") + id.slice(0, 8);
  };

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try { await operation(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "操作失败"); }
    finally { setBusy(false); }
  }

  async function select(id: string) {
    const undo = id === status?.active;
    if (!await confirmAction({ title: undo ? "取消下次启动切换" : "切换下次启动的数据", confirmLabel: "保存启动选择",
      description: undo ? `下次启动继续使用${label(id)}，其他副本仍保留。`
        : `重启后使用「${label(id)}」。当前「${label(status?.active ?? "")}」仍会保留，两个工作区的修改不会同步。` })) return;
    await run(async () => {
      const response = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "select-restore", id }) });
      if (!response.ok) throw new Error((await response.json()).error || "保存选择失败");
      setStatus(await response.json());
      setMessage(undo ? "已取消切换，下次启动仍使用当前数据。" : "已保存启动选择。请重启工作台，刷新网页不会切换数据。");
    });
  }

  async function restore(backup: File) {
    await run(async () => {
      const response = await fetch(api, { method: "POST", headers: { "Content-Type": "application/x-shop-backup" }, body: backup });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "备份校验失败");
      setCreated(result.id);
      setFile(undefined);
      if (input.current) input.current.value = "";
      setMessage("副本已创建。请在下方选择下次启动使用的数据。");
      setStatus(await fetchStatus());
    });
  }

  return <div className={styles.stack}>
    <section className={styles.panel}>
      <h2>备份当前工作台</h2>
      {status && <p>当前使用 · {label(status.active)}</p>}
      <p>请先保存草稿，等待任务结束。备份包含账号、商品、素材、项目、审核和成片，不含 API Key、浏览器未保存的表单和旧版工具数据。</p>
      <a className={styles.button} href={api + "?backup=1"} download>下载 Shop 备份</a>
    </section>
    <section className={styles.panel}>
      <h2>从备份创建副本</h2>
      <p>选择 .shopbackup 文件（最大 32 GB）。校验通过后将单独保存，不覆盖当前数据。</p>
      <div className={styles.toolbar}>
        <label className={styles.field}>选择备份文件<input ref={input} type="file" accept=".shopbackup" disabled={busy}
          onChange={event => { setFile(event.target.files?.[0]); setError(""); setMessage(""); }} /></label>
        <button className={styles.primary} type="button" disabled={!file || busy} onClick={() => file && void restore(file)}>校验并创建副本</button>
      </div>
      {busy && <p role="status">正在处理，请保持页面打开…</p>}
      {message && <p className={styles.feedback} role="status">{message}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {status && <>
        <h3>下次启动 · {label(status.pending)}</h3>
        {status.pending !== status.active && <p className={styles.sample}>尚未切换。重启后两个工作区各自保存修改。</p>}
        <ul>{[{ id: "" }, ...status.copies].map(copy => <li key={copy.id} className={styles.recentRow}>
          <span>{label(copy.id)}{created && created === copy.id && " · 新建"}
            {status.active === copy.id && " · 当前使用"}{status.pending === copy.id && status.active !== copy.id && " · 重启后使用"}</span>
          {status.pending !== copy.id && <button type="button" disabled={busy} onClick={() => select(copy.id)}>
            {copy.id === status.active ? "取消切换" : "下次启动使用"}</button>}
        </li>)}</ul>
      </>}
    </section>
    <details className={styles.panel}>
      <summary>系统诊断</summary>
      <p>排查本地数据库、视频处理、磁盘或任务异常。</p>
      <button type="button" disabled={busy} onClick={() => void run(async () => {
        const response = await fetch(api + "?diagnostics=1");
        if (!response.ok) throw new Error("运行诊断失败");
        setDiagnostics(await response.json());
      })}>运行诊断</button>
      {diagnostics && <ul className={styles.reviewShots}>{diagnostics.map(item => <li key={item.name}>
        <strong>{item.name} · {item.status === "ok" ? "正常" : item.status === "warning" ? "需关注" : "异常"}</strong><p>{item.detail}</p>
      </li>)}</ul>}
    </details>
  </div>;
}
