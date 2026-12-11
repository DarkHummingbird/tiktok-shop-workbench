"use client";

import { useEffect, useState, type FormEvent } from "react";
import { formats, type Asset, type Account, type Dossier, type Format } from "@/lib/commerce/compiler";
import type { VideoImageSeed } from "@/lib/commerce/product-images";
import type { AgentResponse } from "@/lib/commerce/creation-agent";
import { SkillHistory } from "./skill-history";
import { recipes } from "./creation-home";
import styles from "./workbench.module.css";

const storageKey = "clipforge-shop-creation-session";

export function CreationAssistant({ accounts, dossiers, request, openProject, openLibrary, seed, assets, resumeId, remember }: {
  seed?: VideoImageSeed; assets: Asset[]; resumeId?: string; remember: (id: string | undefined) => void;
  accounts: Account[]; dossiers: Dossier[];
  request: <T>(body?: object, query?: string) => Promise<T>;
  openProject: (id: string) => void; openLibrary: (skuId: string) => void;
}) {
  const [result, setResult] = useState<AgentResponse>();
  const [skuId, setSkuId] = useState(seed?.skuId ?? "");
  const [accountId, setAccountId] = useState("");
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const dossier = dossiers.find(item => item.id === skuId);
  const matching = accounts.filter(item => item.category === dossier?.category);
  const account = matching.find(item => item.id === accountId) ?? matching[0];

  useEffect(() => {
    const id = seed ? resumeId : localStorage.getItem(storageKey);
    if (!id) return;
    let active = true;
    request<AgentResponse>({ action: "creation-agent", command: "resume", id, revision: 0 }).then(
      value => { if (active) setResult(current => current ?? value); },
      failure => { if (active) setError(failure.message); },
    );
    return () => { active = false; };
  }, [request, resumeId, seed]);

  async function send(command: string, fields: object = {}) {
    setPending(true);
    setError("");
    try {
      const id = result?.session.id ?? crypto.randomUUID();
      const value = await request<AgentResponse>({ action: "creation-agent", command, id, revision: result?.session.revision ?? 0, ...fields });
      setResult(value);
      localStorage.setItem(storageKey, value.session.id);
      if (seed) remember(value.session.id);
      setInput("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "操作失败，请重试。");
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!input.trim()) return;
    if (result) void send("answer", { text: input });
    else if (dossier && account) void send("start", { skuId, accountId: account.id, text: input, ...(skuId === seed?.skuId && { refs: seed.refs }) });
  }

  const picked = dossiers.find(item => item.id === result?.session.skuId);
  return <section className={styles.panel}>
    <div className={styles.jobHeader}>
      <div><h2>创作助手</h2><p>告诉我想拍什么，我会补齐资料，给你两套开场方向。</p></div>
      <span className={styles.badge}>本地模拟</span>
    </div>
    {result && <>
      <div className={styles.toolbar}>
        <strong>{picked?.name} {result.session.format ? `· ${recipes[result.session.format].name}` : ""}</strong>
        <button disabled={pending} onClick={() => { localStorage.removeItem(storageKey); remember(undefined); setResult(undefined); setError(""); setInput(""); }}>开始新对话</button>
      </div>
      <ol className={styles.chat} aria-label="创作对话">
        {result.session.messages.map((turn, index) => <li key={index} data-role={turn.role}>
          <strong>{turn.role === "operator" ? "你" : "创作助手"}</strong><p>{turn.text}</p>
        </li>)}
        <li data-role="assistant"><strong>创作助手</strong><p>{result.text}</p></li>
      </ol>
      {result.step === "assets" && <button onClick={() => openLibrary(result.session.skuId)}>去商品与素材补资料</button>}
      {result.step !== "done" && <details open={result.step === "route" || undefined}>
        <summary>{result.step === "route" ? "选一种玩法" : "切换玩法"}</summary>
        {result.session.format && <p>切换玩法后，会按照新玩法重新补资料。</p>}
        <div className={styles.toolbar}>{(Object.keys(formats) as Format[]).map(format =>
          <button disabled={pending || format === result.session.format} key={format} onClick={() => void send("route", { format })}>{recipes[format].name}</button>)}</div>
      </details>}
      {result.step === "confirm" && <p>将使用素材：{result.bindings.join("、")}</p>}
      {result.step === "confirm" && <div className={styles.grid}>{result.concepts?.map(concept => <article className={styles.recipe} key={concept.id}>
        <h3>{concept.title}</h3><p>{concept.direction}</p><p>{concept.stages.join(" → ")}</p>
        <button className={styles.primary} disabled={pending} onClick={() => void send("confirm", { concept: concept.id })}>选用{concept.title}</button>
      </article>)}</div>}
      <SkillHistory scope={result.session.id} request={request} refresh={result.session.revision} />
      {result.session.projectId && <button className={styles.primary} onClick={() => openProject(result.session.projectId!)}>打开脚本项目</button>}
    </>}
    {(!result || result.step === "answer") && <form onSubmit={submit} className={styles.stack}>
      {!result && <div className={styles.form}>
        <label className={styles.field}>选商品<select value={skuId} required onChange={event => setSkuId(event.target.value)}>
          <option value="">请选择</option>{dossiers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}
        </select></label>
        {matching.length > 0 && <label className={styles.field}>视频账号<select value={account?.id ?? ""} onChange={event => setAccountId(event.target.value)}>
          {matching.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
      </div>}
      {!result && skuId === seed?.skuId && <p>将带入：{assets.filter(item => seed.refs.includes(item.id)).map(item => item.name).join("、")}</p>}
      {!result && !dossiers.length && <button type="button" onClick={() => openLibrary("")}>先新增商品</button>}
      <label className={styles.field}>{result?.label ?? "你想拍什么？"}
        <textarea required maxLength={result ? 300 : 600} value={input} onChange={event => setInput(event.target.value)}
          placeholder={result ? "补充你的实际情况" : "例如：拍个开箱体验，让租房的人看看这件商品怎么用"} />
      </label>
      <div><button className={styles.primary} disabled={pending || !input.trim() || (!result && !account)}>发送</button></div>
    </form>}
    {pending && <p role="status">创作助手正在处理…</p>}
    {error && <p role="alert" className={styles.error}>{error} {result && <button disabled={pending} onClick={() => void send("resume")}>重新读取对话</button>}</p>}
  </section>;
}
