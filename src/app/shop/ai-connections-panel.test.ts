import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AIConnectionsPanel } from "./ai-connections-panel";
import { AgentModelProvider, AgentModelSelect } from "./agent-model";
import { MediaModelSelect } from "./media-model-select";
import type { ShopAIConnection, ShopAIModels } from "@/lib/commerce/ai-catalog";

async function mountPanel(saved: ShopAIConnection, models: string[], details: Partial<ShopAIModels> = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const request = vi.fn().mockResolvedValueOnce([saved]).mockResolvedValueOnce({ source:"account",models,...details })
    .mockImplementation(async ({enabledModels,model,textRate}) => ({...saved,enabledModels,model,textRate}));
  await act(async () => root.render(createElement(AIConnectionsPanel, { request, onChange:vi.fn() })));
  const button = (name:string) => Array.from(container.querySelectorAll("button")).find(b =>
    (b.getAttribute("aria-label") || b.textContent) === name)!;
  const click = async (name:string) => act(async () => button(name).click());
  return {container,request,button,click,cleanup:async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }};
}

it("keeps legacy Bailian rates and selections when the directory omits a model",async()=>{
  const saved = {provider:"qwen",configured:true,model:"qwen-plus",workspace:"shop-test",
    textRate:{currency:"CNY",input:1,output:3}} as const;
  const {container,button,click,request,cleanup}=await mountPanel(saved,["qwen4-max","qwen-image-3.0","audio-only"]);
  try {
    await click("读取账号模型");
    expect(button("保存 API 配置").disabled).toBe(true);
    expect(container.textContent).toContain("目录未列出");
    expect(button("暂未适配 audio-only").disabled).toBe(true);
    await click("移除 Qwen Image 3.0");
    expect(button("添加 Qwen Image 3.0").disabled).toBe(false);
    await click("保存 API 配置");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({key:"",workspace:"shop-test",model:"qwen-plus",textRate:saved.textRate}));
    expect(request.mock.calls.at(-1)![0].enabledModels).not.toContain("qwen-image-3.0");
  } finally {await cleanup();}
});

it("shows mixed Ark directory, opts into one video, and never enables unsupported ids",async()=>{
  const mini="doubao-seedance-2-0-mini-260615";
  const {container,button,click,request,cleanup}=await mountPanel({provider:"doubao",configured:true,model:"doubao-seed-2-1-lite-260915"},
    [mini,"doubao-seedance-2-6-future"]);
  try {
    await click("读取账号模型");
    expect(button("暂未适配 doubao-seedance-2-6-future").disabled).toBe(true);
    await click("添加 Seedance 2.0 Mini");
    expect(container.querySelector("summary")?.textContent).toContain("修改未保存");
    expect(button("已添加 Seedance 2.0 Mini").disabled).toBe(true);
    await click("移除 Seedance 2.5");
    await click("保存 API 配置");
    const ids = request.mock.calls.at(-1)![0].enabledModels;
    expect(ids).toContain(mini);
    expect(ids).not.toContain("doubao-seedance-2-5-260628");
    expect(container.querySelector("summary")?.textContent).toContain("已保存 Key");
  } finally {await cleanup();}
});

it("adds all five Ark text versions without removing pending selections on refresh", async () => {
  const ids = ["coze-2-2-turbo-261215","deepseek-v4-1-flash-260910","deepseek-v4-1-flash-261017",
    "deepseek-v4-1-flash-261214","deepseek-v4-1-flash-economy-261017"];
  const seed = "doubao-seed-2-1-lite-260915";
  const catalog = { source:"account", models:[...ids,seed,"future"], domains:{future:"LLM"} } as const;
  const {button,click,request,cleanup} = await mountPanel({provider:"doubao", configured:true,model:seed,
    enabledModels:[seed]}, [...catalog.models], {domains:catalog.domains});
  try {
    await click("读取账号模型");
    expect(button("暂未适配 future").textContent).toContain("暂无适用的文字报价");
    for (const id of ids) await click("添加 "+id);
    request.mockResolvedValueOnce(catalog);
    await click("刷新账号目录");
    for (const id of ids) expect(button("已添加 "+id).disabled).toBe(true);
    await click("保存 API 配置");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({model:seed,enabledModels:[seed,...ids],textRate:null}));
  } finally { await cleanup(); }
});

it("allows the first enabled model to be a directory-priced Bailian partner",async()=>{
  const id = "partner/chat";
  const {button,click,request,cleanup} = await mountPanel({provider:"qwen", configured:true,model:"qwen4-max",
    workspace:"shop-test",enabledModels:[]}, [id], {directoryRates:{[id]:{currency:"CNY",input:3,output:4,directoryDate:"2026-12-16"}}});
  try {
    await click("读取账号模型");
    expect(button("添加 "+id).textContent).toContain("目录最高价");
    await click("添加 "+id);
    await click("保存 API 配置");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({model:id,enabledModels:[id],textRate:null}));
  } finally { await cleanup(); }
});

it("DeepSeek selections stay automatically priced with multiple text models",async()=>{
  const models=["deepseek-flash","deepseek-v4-pro"];
  const {container,click,request,cleanup}=await mountPanel({provider:"deepseek",configured:true,model:models[0]},models);
  try {
    await click("读取账号模型");
    expect(container.querySelector('input[type="number"]')).toBeNull();
    await click("添加 deepseek-v4-pro");
    await click("保存 API 配置");
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({key:"",textRate:null,enabledModels:models}));
  } finally {await cleanup();}
});

it("exposes only enabled models per task including trial selectors and resets stale choices",async()=>{
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const container=document.createElement("div");
  const root=createRoot(container);
  const enabledModels=["doubao-seed-2-1-lite-260915","doubao-seed-2-1-pro-260915","doubao-seedance-2-0-mini-260615"];
  const connections=[{provider:"doubao",configured:true,model:enabledModels[0],enabledModels}];
  const request=vi.fn().mockResolvedValue({connections,liveEnabled:false});
  const change=vi.fn();
  try {
    await act(async()=>root.render(createElement(MediaModelSelect,{use:"video",trial:true,request,change,label:"视频",
      value:{provider:"doubao",model:"doubao-seedance-2-5-260628",mode:"fixture"}})));
    expect(change).toHaveBeenCalledWith(undefined);
    expect(Array.from(container.querySelectorAll("option"),o=>o.value)).toEqual(["","doubao:"+enabledModels[2]]);
    request.mockResolvedValue(connections);
    await act(async()=>root.render(createElement(AgentModelProvider,{request,revision:1},createElement(AgentModelSelect,{}))));
    expect(Array.from(container.querySelectorAll("option"),o=>o.value)).toEqual(["","doubao:"+enabledModels[0],"doubao:"+enabledModels[1]]);
  } finally {await act(async()=>root.unmount());vi.unstubAllGlobals();}
});

it("shows the billing platform in one selector and keeps each exact route distinct", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const request = vi.fn().mockResolvedValue([
    {provider:"deepseek",configured:true,model:"deepseek-v4-pro"},
    {provider:"qwen",configured:true,model:"deepseek-v4-pro"},
    {provider:"doubao",configured:true,model:"deepseek-v4-1-flash-economy-261017"},
  ]);
  try {
    await act(async()=>root.render(createElement(AgentModelProvider,{request,revision:1},createElement(AgentModelSelect,{}))));
    expect(container.querySelectorAll("select")).toHaveLength(1);
    const select = container.querySelector("select")!;
    expect(Array.from(select.options, option => [option.textContent,option.value])).toEqual([
      ["规则与模板 · 免费模拟",""],
      ["DeepSeek V4 Pro · DeepSeek 官方","deepseek:deepseek-v4-pro"],
      ["DeepSeek V4 Pro · 阿里云百炼","qwen:deepseek-v4-pro"],
      ["DeepSeek V4.1 Flash Economy 261017 · 火山方舟","doubao:deepseek-v4-1-flash-economy-261017"],
    ]);
    await act(async()=>{
      select.value = "qwen:deepseek-v4-pro";
      select.dispatchEvent(new Event("change",{bubbles:true}));
    });
    expect(select.selectedOptions[0].textContent).toBe("DeepSeek V4 Pro · 阿里云百炼");
  } finally {await act(async()=>root.unmount());vi.unstubAllGlobals();}
});
