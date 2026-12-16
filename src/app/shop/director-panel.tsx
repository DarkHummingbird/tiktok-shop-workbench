"use client";

import { modelLabel } from "@/lib/commerce/ai-catalog";
import { AgentModelSelect, useAgentModel } from "./agent-model";

import { useState } from "react";
import { directors, type Director } from "@/lib/commerce/director-plan";
import type { previewDirector } from "@/lib/commerce/director-store";
import { playbooks, shotLines, type Production } from "@/lib/commerce/storyboard";
import styles from "./workbench.module.css";

type Preview = Awaited<ReturnType<typeof previewDirector>>;
export function DirectorPanel({draft,seconds,sparse,dirty,pending,reviewed,request,operate,confirm}: {
  draft:Production; seconds:number; sparse:boolean; dirty:boolean; pending:boolean; reviewed:boolean;
  request:<T>(body?:object,query?:string)=>Promise<T>;
  operate:(work:()=>Promise<void>,label:string)=>Promise<void>;
  confirm:(ticket:string)=>Promise<void>;
}) {
  const {provider,connection,configured,generate:runText}=useAgentModel(request);
  const [skill,setSkill] = useState<Director["skill"]>(draft.director?.skill ??
    (draft.format==="drama" ? "cinema" : "sales"));
  const [preview,setPreview] = useState<Preview & {model:string}>();
  if (!configured) return <small>当前使用免费模板。如需模型出稿，请在「API 与模型」配置文字模型。</small>;
  if (!provider) return <AgentModelSelect />;
  const blocked = dirty || pending;
  function generate(step:"script"|"board") {
    void operate(async()=>{
      const result = await runText<Preview>(step,{id:draft.id,revision:draft.revision,options:{skill,seconds}});
      if (result && connection) setPreview({...result,model:modelLabel(connection.provider,connection.model)});
    },step==="script"?"正在写脚本，原稿已保留…":"正在按已评审的台词排分镜…");
  }
  return <section className={styles.directorPanel} aria-label="模型创作">
    <div className={styles.jobHeader}>
      <strong>模型创作 · {seconds} 秒</strong><AgentModelSelect />
    </div>
    <div className={styles.actions}>
      <label className={styles.field}>创作方式<select aria-label="模型创作方式" value={skill} onChange={e=>{
        setPreview(undefined);setSkill(e.target.value as Director["skill"]);
      }}>
        <option value="sales">卖点分镜 · 商品展示</option><option value="cinema">AI 分镜导演 · 人物剧情</option>
      </select></label>
      <button type="button" disabled={blocked} onClick={()=>generate("script")}>模型写脚本</button>
      <button type="button" disabled={blocked || !reviewed} onClick={()=>generate("board")}>模型排分镜</button>
    </div>
    <p>{dirty?"请先保存修改。":pending?"先处理本版评审意见。":reviewed?"当前脚本已确认。排分镜将保留台词和说话人。":"可用现稿或先写新稿，评审并确认脚本后即可排分镜。"}</p>
    {seconds>=60 && sparse && <p>目前可展示的商品细节较少。建议先试 30 秒，或补充使用过程和不同角度的素材，避免重复画面。</p>}
    {preview && !blocked && <>
      <h3>{preview.model} · {directors[skill]} · {preview.step==="script"?"脚本":"分镜"}预览</h3>
      <p>模型可能补写未核实的体验或外观，请对照商品原图和档案复核。采用后仍可手动修改。</p>
      {preview.step==="script" ? preview.script.map((beat,i)=><div className={styles.storyDiff} key={i}>
        <strong>{playbooks[draft.format].stages[i]}</strong>
        {[draft.script[i],beat].map((b,k)=><div key={k}><small>{k?"建议稿":"当前稿"}</small>
          <p>{b.action}</p>{b.lineA && <p>{draft.inputs.actorA || "主讲"} · {b.lineA}</p>}{b.lineB && <p>{draft.inputs.actorB || "对手"} · {b.lineB}</p>}
        </div>)}
      </div>) : <>
        <p>{preview.shots.length} 镜 · {preview.summary.silent} 秒未安排对白</p>
        <ol className={styles.directorRows}>{preview.summary.rows.map((r,i)=>{
          const lines = shotLines(preview.shots[i],preview.script);
          return <li key={i}>
            <div><strong>第 {i+1} 镜</strong><small>{r.from}–{r.to} 秒</small></div>
            <div><strong>{r.purpose}</strong><p>{preview.shots[i].direction}</p>
              {(r.start || r.end) && <small>{r.start || (i ? "待核对" : "开场")} → {r.end || "待核对"}</small>}
            </div>
            <div>
              {lines.lineA && <p>{draft.inputs.actorA || "主讲"} · {lines.lineA}</p>}
              {lines.lineB && <p>{draft.inputs.actorB || "对手"} · {lines.lineB}</p>}
              {!r.voice && <small>留白</small>}{r.dense && <small>台词较密，建议试读</small>}
            </div>
          </li>;
        })}</ol>
      </>}
      {preview.notes.map((note,i)=><p role="status" key={i}>{note}</p>)}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={()=>void operate(()=>confirm(preview.ticket),"正在保存…")}>
          {preview.step==="script"?"采用脚本":"采用分镜"}</button>
        <button type="button" onClick={()=>setPreview(undefined)}>放弃预览</button>
        <small>确认后更新草稿。预览 15 分钟内有效。</small>
      </div>
    </>}
  </section>;
}
