import { createHash, randomUUID } from "node:crypto";
import { aiProviders, type ShopAIProvider } from "./ai-catalog";
import { generateShopAIText, readAIConnection, resolveTextModel } from "./ai-connections";
import { textEstimate } from "./cost-estimate";
import { reserveSpend } from "./spending";
import { commerceDir, recordTaskEvent, store } from "./store";

export const textTasks = {
  intent:"玩法识别", concept:"创意提案", script:"脚本创作", board:"分镜创作", review:"脚本评审", repair:"画面返工",
} as const;
type Task = keyof typeof textTasks;
export type TextKind = typeof textTasks[Task] | "改稿复查";
export type TextClient = {
  provider:ShopAIProvider; model:string;
  ask:(system:string, input:string, maxTokens?:number, schema?:object)=>Promise<string>;
};
type Scope = {accountId:string; skuId:string; projectId?:string};
type Quote = {
  ticket:string; kind:TextKind; model:string; provider:ShopAIProvider;
  estimate:NonNullable<ReturnType<typeof textEstimate>>;
};
export class QuoteRequired extends Error {
  constructor(readonly quote:Quote) { super("请先确认本次费用"); }
}

// Keep the first answer on the server. The browser cannot supply its own repair for review.
type Answer = { fingerprint:string; text:string };
const inFlight = new Set<string>();
const approvals = new Map<string,{ expires:number; fingerprint:string; prior?:Answer }>();
function digest(value:unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export async function runAgentText(
  provider:ShopAIProvider, task:Task, auth:{model?:unknown; approval?:unknown; confirmed?:unknown},
  prepare:()=>{scope:Scope; version:unknown; run:(client:TextClient)=>Promise<unknown>},
) {
  if (aiProviders[provider].mediaOnly) throw new Error("请选择文字模型");
  const saved = await readAIConnection(provider);
  if (!saved?.key || !saved.model) throw new Error("请先在「API 与模型」配置文字模型");
  const config = resolveTextModel(provider, saved, auth.model);
  const {model} = config;
  const {scope,version,run} = prepare();
  const ticket = typeof auth.approval==="string" ? auth.approval : "";
  const approval = approvals.get(ticket);
  const stale = "报价已过期、已使用或资料有变，请重新核对费用";
  if ((auth.approval!==undefined || auth.confirmed!==undefined) &&
      (!approval || auth.confirmed!==true || approval.expires<=Date.now())) throw new Error(stale);
  let first:Answer|undefined;
  let sent = false;
  const ask:TextClient["ask"] = async (system,input,_limit,schema)=>{
    if (first && task!=="repair") throw new Error("再次调用需要重新确认");
    const kind = first ? "改稿复查" : textTasks[task];
    const prompt = [system,input,schema && "仅输出符合以下 JSON Schema 的 JSON，不要附带解释。\n"+JSON.stringify(schema)]
      .filter(Boolean).join("\n");
    const estimate = textEstimate(provider,model,prompt,undefined,config.textRate);
    if (!estimate) throw new Error("请先在「API 与模型」补充文字模型单价");
    const requestId = digest([provider,model,config.workspace,scope,version,kind,prompt]);
    const fingerprint = digest([requestId,commerceDir(),config.key,estimate,first?.fingerprint]);
    const operation = digest([commerceDir(),scope,version,kind]);
    if (inFlight.has(operation)) throw new Error("当前步骤正在执行，请等待结果，不会重复发送");
    if (!first && approval?.prior) {
      if (approval.prior.fingerprint!==fingerprint) throw new Error(stale);
      first = approval.prior;
      return first.text;
    }
    if (!approval || sent) {
      for (const [key,item] of approvals) if (item.expires<=Date.now()) approvals.delete(key);
      if (approvals.size>=128) approvals.delete(approvals.keys().next().value!);
      const key = randomUUID();
      approvals.set(key,{fingerprint,expires:Date.now()+300000,prior:first});
      throw new QuoteRequired({ticket:key,kind,model,provider,estimate});
    }
    if (approval.fingerprint!==fingerprint || approvals.get(ticket)!==approval) throw new Error(stale);
    for (const [key,item] of approvals) if (item.fingerprint===fingerprint) approvals.delete(key);
    const prefix = "text:"+requestId+":";
    const id = prefix+ticket;
    const db = store();
    db.transaction(()=>{
      const unknown = db.prepare(`SELECT 1 FROM shop_spend s WHERE s.id GLOB ? AND s.state='pending'
        AND NOT EXISTS (SELECT 1 FROM shop_task_events t WHERE t.taskId=s.id AND t.status='received')`).get(prefix+"*");
      if (unknown) throw new Error("相同请求正在执行或结果未知，请先在费用记录中核账，未重复发送");
      reserveSpend(id,kind,scope,{provider,model,mode:"live"},estimate);
    }).immediate();
    sent = true;
    inFlight.add(operation);
    let raw:string;
    try {
      raw = (await generateShopAIText(provider,prompt,config)).text;
      recordTaskEvent(id,"agent-text","received");
    } catch (error) {
      const detail=error instanceof Error && error.message.startsWith("厂商返回 HTTP") ? error.message : "文字请求结果未知。";
      throw new Error(detail+"未自动重发。请先核对厂商账单和费用记录，原稿未修改");
    } finally {
      inFlight.delete(operation);
    }
    const text = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,"$1");
    first = {fingerprint,text};
    return text;
  };
  try {
    return {result:await run({provider,model,ask})};
  } catch (error) {
    if (error instanceof QuoteRequired) return {quote:error.quote};
    if (error instanceof SyntaxError) throw new Error("模型未返回有效 JSON，原稿未改，请检查费用记录");
    throw error;
  }
}
