"use client";

import { AgentModelSelect, useAgentModel } from "./agent-model";

import Image from "next/image";
import { playbooks } from "@/lib/commerce/storyboard";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { formats, roles, type Asset, type Account, type Dossier, type Format } from "@/lib/commerce/compiler";
import type { VideoImageSeed } from "@/lib/commerce/product-images";
import type { AgentResponse } from "@/lib/commerce/creation-agent";
import { AppliedMemory, CreativeHistory } from "./creative-memory";
import { clearRecovery, readRecovery, writeRecovery } from "./recovery";
import { ReferencePlayer } from "./reference-player";
import { SkillHistory } from "./skill-history";
import { recipes } from "./creation-home";
import styles from "./workbench.module.css";

export function CreationAssistant({ scope, changeScope, workspaceKey, accounts, dossiers, request, openProject, openLibrary, seed, assets, resumeId, remember }: {
  scope: string; changeScope: (id:string) => void; workspaceKey: string; seed?: VideoImageSeed; assets: Asset[]; resumeId?: string; remember: (id: string | undefined) => void;
  accounts: Account[]; dossiers: Dossier[];
  request: <T>(body?: object, query?: string) => Promise<T>;
  openProject: (id: string) => void; openLibrary: (skuId: string, role?: "product" | "pacing") => void;
}) {
  const {provider,connection,configured,generate}=useAgentModel(request);
  const [suggestion,setSuggestion]=useState<{format:Format;reason:string;proof:string;id:string;provider:string;model:string}>();
  const storageKey = "clipforge-shop-creation-session:" + workspaceKey + ":" + scope;
  const [result, setResult] = useState<AgentResponse>();
  const [skuId, setSkuId] = useState(seed?.skuId ?? "");
  const [accountId, setAccountId] = useState("");
  const [editing, setEditing] = useState(false);
  const chat = useRef<HTMLOListElement>(null);
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [inputFailed, setInputFailed] = useState(false);
  const [inputState, setInputState] = useState({key:"", text:""});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const dossier = dossiers.find(item => item.id === skuId);
  const matching = accounts.filter(item => item.category === dossier?.category);
  const account = matching.find(item => item.id === accountId) ?? matching.find(item => item.id === scope) ?? (!scope ? matching[0] : undefined);
  const inputKey = "shop-assistant-draft:" + workspaceKey + ":" + (result ?
    [result.session.id, result.session.format, result.key].join(":") : ["new", account?.id, skuId].join(":"));
  const recovered = inputState.key !== inputKey ? readRecovery<string>(inputKey) : undefined;
  const input = inputState.key === inputKey ? inputState.text : typeof recovered === "string" ? recovered : "";
  function setInput(text: string) {
    setInputState({key:inputKey, text});
    if (!text) clearRecovery(inputKey);
    setInputFailed(!!text && !writeRecovery(inputKey, text));
  }
  useEffect(() => {
    if (chat.current) chat.current.scrollTop = chat.current.scrollHeight;
  }, [result]);

  useEffect(() => {
    let id = resumeId;
    try {
      if (!id && !seed) id = localStorage.getItem(storageKey) ?? (!scope ? localStorage.getItem("clipforge-shop-creation-session") : null) ?? undefined;
    }
    catch { setError("浏览器无法读取上次会话，可在本页继续创作。"); }
    if (!id) return;
    let active = true;
    request<AgentResponse>({ action: "creation-agent", command: "resume", id, revision: 0 }).then(
      value => {
        if (active && (resumeId || value.step !== "done") && (!scope || scope === value.session.accountId)) setResult(current => current ?? value);
      },
      failure => { if (active) setError(failure.message); },
    );
    return () => { active = false; };
  }, [request, resumeId, seed, storageKey, scope]);

  async function send(command: string, fields: object = {}) {
    setPending(true);
    setError("");
    try {
      const id = result?.session.id ?? crypto.randomUUID();
      const value = await request<AgentResponse>({ action: "creation-agent", command, id, revision: result?.session.revision ?? 0, ...fields });
      if (scope && scope !== value.session.accountId) changeScope(value.session.accountId);
      setResult(value);
      setEditing(false);
      try {
        localStorage.setItem("clipforge-shop-creation-session:" + workspaceKey + ":" + value.session.accountId, value.session.id);
        if (!scope) localStorage.setItem(storageKey, value.session.id);
      } catch { setError("会话已生成，浏览器无法保存继续入口。"); }
      remember(value.session.id);
      if (command === "answer" || command === "start") setInput("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "操作失败，请重试。");
    } finally {
      setPending(false);
    }
  }

  async function suggest(task:"intent"|"concept") {
    if (!result) return;
    setPending(true);
    setError("");
    try {
      const fields={id:result.session.id,revision:result.session.revision};
      if (task==="intent") {
        const advice=await generate<{format:Format;reason:string}>(task,fields);
        if (advice && connection) setSuggestion({...advice,proof:result.proof,id:fields.id,provider:connection.provider,model:connection.model});
      } else {
        const updated=await generate<AgentResponse>(task,fields);
        if (updated) setResult(updated);
      }
    } catch(e) { setError(e instanceof Error ? e.message : "暂时无法提供建议"); }
    finally { setPending(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !input.trim()) return;
    if (result) void send("answer", { text: input });
    else if (dossier && account) void send("start", { skuId, accountId: account.id, text: input, ...(skuId === seed?.skuId && { refs: seed.refs }) });
  }

  const missingRole = result?.choices.some(asset => asset.role === "product") ? "pacing" : "product";
  const showBrief = result && result.session.format && result.step !== "done";
  return <section className={styles.panel}>
    <div className={styles.jobHeader}>
      <div><h2>{result ? result.step === "done" ? "脚本草稿已建立" : result.step === "confirm" ? "选择开场方向" : "补充创作资料" : "描述你的想法"}</h2>
        {!result && <p>选择商品，说一句想拍什么。我会追问缺少的资料，再给你两套开场方向。</p>}</div>
      <span className={styles.badge}>{provider ? "模型按次确认" : "规则引导 · 免费"}</span>
    </div>
    <CreativeHistory key={scope} request={request} accounts={accounts} dossiers={dossiers} scope={scope}
      disabled={pending || editing || memoryBusy} current={result?.session.id} refresh={result?.session.revision}
      resume={id => void send("resume", { id, revision: 0 })} />
    <div className={showBrief ? styles.agentDesk : undefined}>
    <div>
    {result && <>
      <div className={styles.toolbar}>
        <strong>{result.account.name} · {result.product.name} {result.session.format ? `· ${recipes[result.session.format].name}` : ""}</strong>
        <button disabled={pending || editing || memoryBusy} onClick={() => {
          try {
            for (const key of [storageKey, "clipforge-shop-creation-session:" + workspaceKey + ":" + result.session.accountId,
              "clipforge-shop-creation-session:" + workspaceKey + ":", "clipforge-shop-creation-session"]) {
              if (localStorage.getItem(key) === result.session.id) localStorage.removeItem(key);
            }
          } catch { /* this tab still works */ }
          remember(undefined); setResult(undefined); setError("");
        }}>开始新对话</button>
      </div>
      <ol ref={chat} className={styles.chat} aria-label="创作对话">
        {result.session.messages.map((turn, index) => <li key={index} data-role={turn.role}>
          <strong>{turn.role === "operator" ? "你" : "创作助手"}</strong><p>{turn.text}</p>
        </li>)}
        {result.step !== "done" && <li data-role="assistant"><strong>创作助手</strong><p>{result.text}</p></li>}
      </ol>
      {configured && result.step!=="done" && <div className={styles.toolbar}>
        <AgentModelSelect disabled={pending} />
        {provider && <>
          <button type="button" disabled={pending || editing || memoryBusy} onClick={()=>void suggest("intent")}>请模型推荐玩法</button>
          {result.step==="confirm" && <button type="button" disabled={pending || editing || memoryBusy}
            onClick={()=>void suggest("concept")}>请模型给两套开场</button>}
        </>}
        {suggestion?.proof===result.proof && suggestion.id===result.session.id && suggestion.provider===connection?.provider && suggestion.model===connection.model && <p>建议「{recipes[suggestion.format].name}」 · {suggestion.reason}
          {suggestion.format!==result.session.format && <button type="button" disabled={pending || editing || memoryBusy}
            onClick={()=>void send("route",{format:suggestion.format})}>采用玩法</button>}</p>}
      </div>}
      {result.step === "assets" && <button disabled={editing || pending || memoryBusy} onClick={() => openLibrary(result.session.skuId, missingRole)}>
        {missingRole === "product" ? "去上传商品原图" : "去上传参考视频"}
      </button>}
      {result.step !== "done" && <details open={result.step === "route" || undefined}>
        <summary>{result.step === "route" ? "选一种玩法" : "切换玩法"}</summary>
        {result.session.format && <p>切回已填写过的玩法时，会保留之前的回答。</p>}
        <div className={styles.toolbar}>{(Object.keys(formats) as Format[]).map(format =>
          <button disabled={editing || pending || format === result.session.format} key={format} onClick={() => void send("route", { format })}>{recipes[format].name}</button>)}</div>
      </details>}
      {result.step==="confirm" && result.ideaModel && <p>开场由 {result.ideaModel} 生成，请核对商品事实再选用。</p>}
      {result.step === "confirm" && <p>将使用素材：{result.bindings.join("、")}</p>}
      {result.step === "confirm" && <div className={styles.grid}>{result.concepts?.map(concept => <article className={styles.recipe} key={concept.id}>
        <h3>{concept.title}{result.applied.opening === concept.id && " · 常用"}</h3><p>{concept.direction}</p><p>{concept.stages.join(" → ")}</p>
        <button className={styles.primary} disabled={editing || pending || memoryBusy} onClick={() => void send("confirm", { concept: concept.id, proof: result.proof })}>选用{concept.title}</button>
      </article>)}</div>}
      <SkillHistory scope={result.session.id} request={request} refresh={result.session.revision} />
      {result.session.projectId && <button className={styles.primary} onClick={() => openProject(result.session.projectId!)}>打开脚本项目</button>}
    </>}
    {(!result || result.step === "answer") && !editing && <form onSubmit={submit} className={styles.stack}>
      {!result && <div className={styles.form}>
        <label className={styles.field}>选商品<select aria-label="选商品" value={skuId} disabled={pending} required onChange={event => { setSkuId(event.target.value); setAccountId(""); }}>
          <option value="">请选择</option>{dossiers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}
        </select></label>
        {matching.length > 0 && <label className={styles.field}>视频账号<select aria-label="视频账号" disabled={pending} value={account?.id ?? ""} onChange={event => setAccountId(event.target.value)}>
          {!account && <option value="">当前账号品类不同，请另选</option>}
          {matching.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
      </div>}
      {!result && seed && seed.refs.length > 0 && skuId === seed.skuId && <p>将带入：{assets.filter(item => seed.refs.includes(item.id)).map(item => item.name).join("、")}</p>}
      {!result && dossier && !matching.length && <p role="alert" className={styles.sample}>没有与商品品类匹配的账号，请在「账号设置」添加后继续。</p>}
      {!result && !dossiers.length && <button type="button" onClick={() => openLibrary("")}>先新增商品</button>}
      {!result && account && <p>本次使用 {account.name} · {account.market} / {account.language}，项目费用归此账号。</p>}
      {result?.key === "presenter" && result.account.presenter && !input && <button type="button"
        onClick={() => setInput(result.account.presenter!)}>填入常用人设 · {result.account.presenter}</button>}
      <label className={styles.field}>{result?.label ?? "你想拍什么？"}
        <textarea aria-label={result?.label ?? "你想拍什么？"} required disabled={pending || (!result && !account)} maxLength={result ? 300 : 600} value={input} onChange={event => setInput(event.target.value)}
          placeholder={result ? "补充你的实际情况" : "例如：拍个开箱体验，让租房的人看看这件商品怎么用"} />
      </label>
      {inputFailed && <small role="alert">浏览器没有保存输入，请在离开前发送。</small>}
      {typeof recovered === "string" && recovered && <small>已恢复本机未发送的内容，请核对后发送。</small>}
      {result?.step === "answer" && result.session.format && <small>可一次补充多项，例如「{playbooks[result.session.format].fields.slice(0, 2).map(([, label]) => label + "：…").join("；")}」。</small>}
      <div><button className={styles.primary} disabled={pending || memoryBusy || !input.trim() || (!result && !account)}>发送</button></div>
    </form>}
    {pending && <p role="status">创作助手正在处理…</p>}
    {error && <p role="alert" className={styles.error}>{error} {result && <button disabled={pending} onClick={() => void send("resume")}>重新读取对话</button>}</p>}
    </div>
    {result && showBrief && <aside className={styles.briefReview}>
      {result.pacingId && !editing && <>
        <strong>节奏参考片 · {result.choices.find(item => item.id === result.pacingId)?.name}</strong>
        <ReferencePlayer key={result.pacingId} assetId={result.pacingId} request={request} />
      </>}
      <AppliedMemory key={result.session.id} result={result} request={request} disabled={editing || memoryBusy || pending}
        setBusy={setMemoryBusy} reload={() => void send("resume")} toggle={() => void send("preferences", {skip: !result.session.skipPreferences})} />
      <BriefReview key={result.session.id + result.session.revision + result.proof} result={result}
        pending={pending || memoryBusy} editing={editing} setEditing={setEditing} submit={fields => void send("amend", fields)} />
    </aside>}
    </div>
  </section>;
}

function BriefReview({ result, editing, pending, setEditing, submit }: {
  result: AgentResponse; editing: boolean; pending: boolean;
  setEditing: (value: boolean) => void; submit: (fields: object) => void;
}) {
  const { session, choices, account, product } = result;
  const fields = playbooks[session.format!].fields;
  const [refs, setRefs] = useState(result.images);
  const [pacing, setPacing] = useState(result.pacingId ?? "");
  const isRemake = session.format === "remake";
  const pacingChoices = choices.filter(asset => asset.role === "pacing");
  const valid = refs.length <= 6 && choices.some(asset => asset.role === "product" && refs.includes(asset.id)) && (!isRemake || !!pacing);
  return <div>
    <div className={styles.jobHeader}><h3>本次创作资料</h3>
      {!editing && <button type="button" disabled={pending} onClick={() => setEditing(true)}>修改资料与素材</button>}
    </div>
    <p>{account.name} · {account.market} · {account.language}</p>
    <strong>{product.name} · {product.sku}</strong>
    <p>商品事实 · {product.facts}</p>
    {product.claim && <p>有依据的卖点 · {product.claim}（{product.evidence}）</p>}
    <form className={styles.stack} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      if (valid && editing) submit({ inputs: Object.fromEntries(fields.map(([key]) => [key, data.get(key)])),
        refs, ...(isRemake && { pacingId: pacing }) });
    }}>
      {fields.map(([key, label]) => editing ?
        <label key={key} className={styles.field}>{label}
          <textarea aria-label={label} name={key} maxLength={300} defaultValue={session.inputs[key] ?? ""} placeholder="留空让助手继续追问" />
        </label> : <div key={key}><strong>{label}</strong><p>{session.inputs[key] || "待补充"}</p></div>)}
      <strong>{editing ? "勾选要用的图片，至少一张商品原图" : "已带入图片"}</strong>
      <div className={styles.bindingList}>
        {choices.filter(item => item.role !== "pacing" && (editing || refs.includes(item.id))).map(asset =>
          <label key={asset.id}>
            {editing && <input type="checkbox" checked={refs.includes(asset.id)}
              disabled={pending || (refs.length >= 6 && !refs.includes(asset.id))}
              onChange={event => setRefs(event.target.checked ? [...refs, asset.id] : refs.filter(id => id !== asset.id))} />}
            <Image src={"/api/shop?asset=" + asset.id} unoptimized width={48} height={48} alt="" />
            <span>{asset.name}<small>{roles[asset.role]}</small></span>
          </label>)}
      </div>
      {isRemake && editing && <div>
        <label className={styles.field}>节奏参考片<select aria-label="节奏参考片" value={pacing} onChange={e => setPacing(e.target.value)}>
          <option value="">请选择参考片</option>
          {pacingChoices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        {pacing && <><p>取节奏参考 · {pacingChoices.find(item => item.id === pacing)?.name}</p>
          <video className={styles.video} controls preload="metadata" src={"/api/shop?asset=" + pacing} /></>}
      </div>}
      {editing && <>
        {!valid && <p className={styles.sample}>请检查原图和参考片。素材不足时，先取消修改并去素材库补充。</p>}
        <div className={styles.actions}>
          <button disabled={pending || !valid} className={styles.primary}>保存资料并更新方案</button>
          <button type="button" disabled={pending} onClick={() => {
            setRefs(result.images); setPacing(result.pacingId ?? ""); setEditing(false);
          }}>取消修改</button>
        </div>
      </>}
    </form>
  </div>;
}
