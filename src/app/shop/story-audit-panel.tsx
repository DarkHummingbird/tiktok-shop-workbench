import { AgentModelSelect, useAgentModel } from "./agent-model";
import { shotLedger } from "@/lib/commerce/director-plan";
import { useEffect, useMemo, useState } from "react";
import type { Production } from "@/lib/commerce/storyboard";
import type { Dossier } from "@/lib/commerce/compiler";
import { productRules } from "@/lib/commerce/product-rules";
import { locationOf, planStoryRepair, type Finding, type TextEdit } from "@/lib/commerce/story-audit";
import { sequencePlan } from "@/lib/commerce/sequence-plan";
import { studioShot, motions } from "@/lib/commerce/studio";
import styles from "./workbench.module.css";

type ModelPreview = { ticket:string; edits:TextEdit[]; rounds:number; remaining:number; scope:string };
type History = { revision:number; undone:boolean; edits:TextEdit[] };

export function StoryAuditPanel({ draft, product, dirty, pending, request, confirm, locate }: {
  draft: Production; product: Dossier; dirty: boolean; pending: boolean;
  request: <T>(body?: object, query?: string) => Promise<T>;
  confirm: (undo:boolean, preview:object) => void;
  locate: (issue:Finding) => void;
}) {
  const { issues, edits, remaining } = useMemo(() => planStoryRepair(draft,product),[draft,product]);
  const [last,setLast] = useState<History | null>();
  const [error,setError] = useState("");
  const [selected,setSelected] = useState("");
  const preview = { skuId:draft.skuId, facts:product.facts, guardrails:product.guardrails, edits };
  const key = JSON.stringify(preview);
  const {provider,configured,generate}=useAgentModel(request);
  const [working,setWorking] = useState(false);
  const [proposal,setProposal] = useState<ModelPreview>();
  const scope = JSON.stringify([draft.id,draft.revision,key]);
  const active = proposal?.scope===scope && !dirty ? proposal : undefined;
  const canApply = !dirty && !pending && !working;
  const plan = sequencePlan(draft);
  const silent = plan.filter((_,i)=>{
    const v=studioShot(draft,draft.shots[i]).voice;
    return !v.lineA.trim() && !v.lineB.trim() && !draft.shots[i].voiceId;
  });
  const seconds = plan.at(-1)?.to ?? 0;
  const silentSeconds = silent.reduce((sum,item)=>sum+item.to-item.from,0);
  async function rewrite() {
    setWorking(true); setError(""); setProposal(undefined); setSelected("");
    try {
      const result=await generate<ModelPreview>("repair",{id:draft.id,revision:draft.revision});
      if (result) setProposal({...result,scope});
    } catch(e) { setError(e instanceof Error ? e.message : "未获得可用改稿，请手动核对"); }
    finally { setWorking(false); }
  }
  const hard = issues.filter(i=>i.blocking).length;
  useEffect(() => {
    let active = true;
    request<History|null>(undefined,"?storyRepair="+draft.id).then(history => {
      if (active) { setLast(history); setError(""); }
    }, () => { if (active) setError("未能读取最近一次返工，刷新后可重试。"); });
    return () => { active = false; };
  },[draft.id,draft.revision,request]);
  const diff = (changes: TextEdit[]) => changes.map(edit => <div className={styles.storyDiff} key={edit.place+edit.index}>
    <strong>{edit.place} {edit.index+1}</strong>
    <div><small>原稿</small><p>{edit.before}</p></div>
    <div><small>改稿</small><p>{edit.after}</p></div>
  </div>);
  return <div className={styles.flowHint} aria-label="商品与剧情核对">
    <strong>剧情核对 · {issues.length ? `${hard} 处需改，${issues.length-hard} 处请复核` : "未发现已知文字冲突"}</strong>
    <p>{product.sku} · {productRules(product).notes}</p>
    {draft.director && draft.shots.length>0 && <details><summary>逐镜接续 · 人物、商品与场景</summary>
      <p>根据画面文字推演。已记录的接镜实况优先，实际成片仍需核对。</p>
      <ol>{shotLedger(draft).map((row,i)=><li key={draft.shots[i].id}>
        第 {i+1} 镜 · {row.start || "未指定"} → {row.end || "未指定"}
        {draft.shots[i].handoff && "（已接入上镜实况）"}
      </li>)}</ol>
    </details>}
    {seconds>=30 && <details><summary>分镜节奏 · {seconds} 秒 · {plan.length} 镜 · {silentSeconds} 秒未安排台词</summary>
      {silentSeconds>=seconds/2 && <p>至少一半的时长没有台词或外配音。请确认是刻意留白，还是需要补充讲解。</p>}
      <ol>{plan.map((item,i)=>{
        const spec=studioShot(draft,draft.shots[i]);
        return <li key={i}>{item.from}–{item.to} 秒 · {item.purpose} · {motions[spec.motion.move]} · {silent.includes(item) ? "留白" : "有台词或外配音"}</li>;
      })}</ol>
      <small>节奏建议不改动已有台词。时长按整镜统计，未计算实拍原声和具体语速。</small>
    </details>}
    {issues.length > 0 && <>
      <ul>{issues.map((issue,i) => <li key={i}>
        {issue.blocking ? "需改" : "复核"} · {locationOf(issue)}　
        <button type="button" disabled={pending && issue.place === "分镜"} onClick={() => locate(issue)}>定位</button>
      </li>)}</ul>
      {configured && issues.some(i=>i.field==="画面") && <div className={styles.actions}>
        <AgentModelSelect disabled={working} label="返工文字模型" />
        <button type="button" disabled={!canApply || !provider} onClick={rewrite}>{working ? "模型改稿与复查中…" : "模型整句返工"}</button>
        <small>只改画面文字。生成与复查各确认一次费用，通过后由你决定是否采用。</small>
      </div>}
      {active ? <div className={styles.stack}>
        <strong>模型改稿 · 第 {active.rounds} 轮通过文字复查 · 仍有 {active.remaining} 处需核对</strong>
        {diff(active.edits)}
        <div className={styles.actions}>
          <button type="button" onClick={()=>setProposal(undefined)}>保留原稿</button>
          <button type="button" className={styles.primary} disabled={!canApply}
            onClick={()=>confirm(false,{...preview,edits:active.edits,ticket:active.ticket})}>确认采用模型改稿</button>
        </div>
      </div> : edits.length === 0 ? <p>没有可直接替换的动作，请逐镜核对。</p> :
        selected !== key ? <button type="button" onClick={() => setSelected(key)}>查看自动返工稿（{edits.length} 处）</button> :
        <div className={styles.stack}>
          {diff(edits)}
          <p>已自动复查。{remaining.length ? `仍有 ${remaining.length} 处需人工处理。` : "未再命中已知剧情规则，仍需核对语句和动作。"}
            仅改画面描述，同步沿用原文的首帧备注。台词、选版和成片保留，不自动生成媒体。</p>
          <div className={styles.actions}>
            <button type="button" onClick={()=>setSelected("")}>保留原稿</button>
            <button type="button" className={styles.primary} disabled={!canApply} onClick={()=>confirm(false,preview)}>确认采用返工稿</button>
          </div>
        </div>}
    </>}
    {error && <p role="alert">{error}</p>}
    {last && <details><summary>最近一次文字返工 · 第 {last.revision} 版{last.undone && " · 已撤回"}</summary>
      {diff(last.edits)}
      {!last.undone && (last.revision === draft.revision ?
        <button type="button" disabled={!canApply} onClick={()=>confirm(true,{...preview,edits:last.edits})}>撤回本次文字返工</button>
        : <p>草稿已继续编辑，可对照原稿手动修改。</p>)}
    </details>}
    {(selected === key || last?.revision === draft.revision) && !canApply &&
      <small>{pending ? "请先处理脚本评审意见。" : "请等待草稿保存完成。"}</small>}
    <small>本地规则仅检查文字。选用镜头的实际画面仍需审片。</small>
  </div>;
}
