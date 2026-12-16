import { QuoteRequired, type TextClient } from "./agent-text";
import { randomUUID } from "node:crypto";
import { directorSummary, directors, readDirector } from "./director-plan";
import { directText, sources, type Step } from "./director";
import { draftSnapshot, parseProduction, pendingScriptReview, readProduction, saveProduction } from "./production-store";
import { scriptReviewHistory } from "./script-review-store";
import { recordSkill } from "./skill-history";
import { auditStory, locationOf } from "./story-audit";
import type { Production } from "./storyboard";
import { store } from "./store";

const running = new Set<string>();
const proposals = new Map<string,{snapshot:string; expires:number; draft:Production; step:Step}>();

function context(id:string,revision:number,step:Step) {
  const draft = readProduction(id);
  if (draft.revision!==revision || draft.shots.length) throw new Error("草稿已有更新或已开始制作，请重新打开核对");
  if (pendingScriptReview(id,revision)) throw new Error("请先处理本版评审意见");
  const review = scriptReviewHistory(id).find(r=>r.decidedAt && r.resultRevision===revision);
  if (step==="board" && !review) throw new Error("请先评审当前脚本并确认采用建议或保留原稿");
  const {dossier,account,bindings} = draftSnapshot(draft);
  const snapshot = JSON.stringify([draft,review?.id,dossier,account.language,account.profile,bindings]);
  return {draft,snapshot,dossier,account,bindings};
}

function log(draft:Production,step:Step,status:"成功"|"失败"|"已确认",text:string) {
  const {skill,seconds} = draft.director!;
  recordSkill(draft.id,{id:"director."+step,version:1},status,
    directors[skill]+" · "+sources[skill][1].slice(0,10)+" · "+seconds+" 秒 · "+text);
}

export async function previewDirector(id:string,revision:number,options:unknown,step:unknown,client:TextClient) {
  if (step!=="script" && step!=="board") throw new Error("请选择脚本或分镜");
  const director = readDirector(options);
  const {draft,snapshot,dossier,account,bindings} = context(id,revision,step);
  if (running.has(id)) throw new Error("本项目正在出稿，请稍候");
  running.add(id);
  try {
    const next = await directText(draft,dossier,bindings,account.language,director,step,client.ask,1);
    if (context(id,revision,step).snapshot!==snapshot) throw new Error("创作资料已变，请重新出稿");
    const candidate = {...parseProduction(next),revision};
    const notes = auditStory(candidate,dossier).map(x=>(x.blocking?"需修改 · ":"请复核 · ")+locationOf(x));
    const ticket = randomUUID();
    for(const [key,p] of proposals) if(p.expires<=Date.now() || p.draft.id===id) proposals.delete(key);
    if (proposals.size>=64) proposals.delete(proposals.keys().next().value!);
    proposals.set(ticket,{draft:candidate,snapshot,step,expires:Date.now()+900000});
    log(next,step,"成功",client.model+" · 依据第 "+revision+" 版生成预览，待确认");
    return {ticket,step,notes,script:candidate.script,shots:candidate.shots,summary:directorSummary(candidate)};
  } catch(e) {
    if (e instanceof QuoteRequired) throw e;
    log({...draft,director},step,"失败",e instanceof Error ? e.message : "出稿失败");
    throw e;
  } finally {running.delete(id);}
}

export function confirmDirector(id:string, revision:number, ticket:string) {
  const proposal = proposals.get(ticket);
  if (!proposal || proposal.expires<=Date.now() || proposal.draft.id!==id) throw new Error("出稿预览已过期，请重新生成");
  const saved = store().transaction(()=>{
    if (context(id,revision,proposal.step).snapshot!==proposal.snapshot)
      throw new Error("创作资料或评审已变，请重新核对");
    const value = saveProduction(proposal.draft,revision);
    log(value,proposal.step,"已确认","保存为第 "+value.revision+" 版");
    return value;
  }).immediate();
  proposals.delete(ticket);
  return saved;
}
