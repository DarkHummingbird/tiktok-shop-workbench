"use client";

import { useEffect, useState } from "react";
import styles from "./workbench.module.css";

type BackupStatus = { active: string; pending: string; copies: { id: string; created: string }[] };

export function BackupPanel() {
  const [status, setStatus] = useState<BackupStatus>();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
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

  async function submit(operation: () => Promise<Response>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await operation();
      if (!response.ok) throw new Error((await response.json()).error || "操作失败");
      setStatus(await fetchStatus());
      setMessage(success);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function select(id: string) {
    void submit(() => fetch(api, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "select-restore", id }) }), "已保存启动选择，重新启动工作台后生效。");
  }

  return <section className={styles.panel}>
    <h2>备份与恢复</h2>
    <p>备份包含 Shop 的账号、商品、素材、项目、审核记录和成片。备份前请先保存项目，等待正在处理的任务完成。</p>
    <a className={styles.button} href={api + "?backup=1"} download>下载 Shop 备份</a>
    <h3>从备份恢复</h3>
    <p>恢复文件会校验后保存为单独副本。选用副本并重启工作台后，即可打开其中的项目。可以随时切回原工作台。</p>
    <div className={styles.toolbar}>
      <label className={styles.field}>选择备份文件<input type="file" accept=".shopbackup" disabled={busy}
        onChange={event => setFile(event.target.files?.[0])} /></label>
      <button type="button" disabled={!file || busy} onClick={() => {
        if (file) void submit(() => fetch(api, { method: "POST", headers: { "Content-Type": "application/x-shop-backup" }, body: file }),
          "备份校验通过，恢复副本已就绪。");
      }}>校验并恢复备份</button>
    </div>
    {status && <ul>
      {[{ id: "", created: "" }, ...status.copies].map(copy => <li key={copy.id} className={styles.recentRow}>
        <span>{copy.id ? `恢复副本 ${new Date(copy.created).toLocaleString()} · ${copy.id.slice(0, 8)}` : "原工作台"}
          {status.active === copy.id ? " · 当前使用" : ""}{status.pending === copy.id && status.active !== copy.id ? " · 重启后使用" : ""}</span>
        <button type="button" disabled={busy || status.pending === copy.id} onClick={() => select(copy.id)}>下次启动使用</button>
      </li>)}
    </ul>}
    {busy && <p role="status">正在处理备份，请保持页面打开…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
