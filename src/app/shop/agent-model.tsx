"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { modelLabel, platformName, type ShopAIConnection, type ShopAIProvider } from "@/lib/commerce/ai-catalog";
import { selectedText, textOverride } from "@/lib/commerce/model-selection";
import { costAmount, type textEstimate } from "@/lib/commerce/cost-estimate";
import type { textTasks } from "@/lib/commerce/agent-text";
import { useConfirmAction } from "./action-confirm";
import styles from "./workbench.module.css";

type Request = <T>(body?:object,query?:string)=>Promise<T>;
type Selection = string;
function optionId(connection: ShopAIConnection) {
  return connection.provider + ":" + connection.model;
}
const Context = createContext<{connections:ShopAIConnection[]; selection:Selection; select:(value:Selection)=>void}>({
  connections:[], selection:"", select:()=>{},
});

export function AgentModelProvider({children,request,revision}: {children?:ReactNode; request:Request; revision:number}) {
  const [connections,setConnections]=useState<ShopAIConnection[]>([]);
  const [choice,select]=useState<Selection>("");
  useEffect(()=>{
    let active=true;
    request<ShopAIConnection[]>(undefined,"?aiConnections=1").then(items=>{
      if (active) {
        setConnections(items.flatMap(item => selectedText(item).map(model => ({
          ...item, model, textRate: textOverride(item,model),
        }))));
        select("");
      }
    },()=>{if (active) setConnections([]);});
    return ()=>{active=false;};
  },[request,revision]);
  const selection=connections.some(item=>optionId(item)===choice) ? choice : "";
  return <Context.Provider value={{connections,selection,select}}>{children}</Context.Provider>;
}

export function AgentModelSelect({disabled=false,label="创作文字模型"}:{disabled?:boolean;label?:string}) {
  const {connections,selection,select}=useContext(Context);
  if (!connections.length) return null;
  return <label className={styles.field}>{label}<select aria-label={label} value={selection} disabled={disabled}
    onChange={event=>select(event.target.value as Selection)}>
    <option value="">规则与模板 · 免费模拟</option>
    {connections.map(item=><option key={optionId(item)} value={optionId(item)} title={item.model}>{modelLabel(item.provider,item.model)}</option>)}
  </select></label>;
}

type Reply<T> = {result:T} | {quote:{ticket:string;kind:string;provider:ShopAIProvider;model:string;estimate:ReturnType<typeof textEstimate>}};

export function useAgentModel(request:Request) {
  const {connections,selection}=useContext(Context);
  const confirm=useConfirmAction();
  const connection=connections.find(item=>optionId(item)===selection);
  const provider = connection?.provider;
  async function generate<T>(task:keyof typeof textTasks,fields:object) {
    if (!connection) throw new Error("请先选择文字模型");
    const body={...fields,action:"agent-text",task,provider,model:connection.model};
    let reply=await request<Reply<T>>(body);
    while ("quote" in reply) {
      const {quote}=reply;
      if (quote.model!==connection.model || quote.provider!==provider) throw new Error("模型配置已变，请刷新后重新选择");
      const note=quote.kind==="画面返工" ? "改稿通过规则检查后，复查将另行询价。" :
        quote.kind==="改稿复查" ? "上一步改稿已发送。取消复查将放弃建议稿，已发生的费用仍需核对。" : "";
      if (!await confirm({title:quote.kind+" · 预计 "+costAmount(quote.estimate),
        description:modelLabel(quote.provider,quote.model)+"。本次由"+platformName(quote.provider)+"计费，商品资料和创作文字将发送至该平台。"+
          (connection.directoryRates?.[quote.model] ? "按百炼目录估算，模型如另计思考用量，实际费用可能超出预估。" : "")+
          "每次单独确认，费用以厂商账单为准。"+note,
        confirmLabel:"确认调用一次"})) return;
      reply=await request<Reply<T>>({...body,approval:quote.ticket,confirmed:true});
    }
    return reply.result;
  }
  return {connection,provider,configured:Boolean(connections.length),generate};
}
