// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { POST } from "@/app/api/shop/route";
import { saveAIConnection } from "./ai-connections";
import { runCreationAgent } from "./creation-agent";
import { readProduction, saveProduction } from "./production-store";
import { spending } from "./spending";
import { store } from "./store";
import { JUDGE_IDS } from "@/lib/script-judge";
import { seedStoryboard, type Production } from "./storyboard";

const root=mkdtempSync(join(tmpdir(),"agent-text-test-"));
const fetchMock=vi.fn();
const settings=(model="qwen-plus")=>saveAIConnection("qwen","only-test-secret",model);
beforeAll(async()=>{
  vi.stubEnv("APP_DATA_DIR",root);
  vi.stubGlobal("fetch",fetchMock);
  const db=store();
  db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("acc","测试","general","US","中文","自然",1000);
  db.prepare("INSERT INTO dossiers VALUES (?,?,?,?,?,?,?,?,?)").run("sku","C","杯","general","","白色杯身","","","");
  db.prepare("INSERT INTO assets VALUES (?,?,?,?,?,?)").run("p","杯","product","sku","png","image/png");
  await settings();
});
afterAll(()=>{
  store().close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(root,{recursive:true,force:true});
});

async function post(body:object) {
  const response=await POST(new Request("http://localhost/api/shop",{method:"POST",
    headers:{host:"localhost",origin:"http://localhost","content-type":"application/json"},
    body:JSON.stringify({action:"agent-text",provider:"qwen",...body})}));
  return response.json();
}
function answer(value:unknown) {
  fetchMock.mockResolvedValueOnce(Response.json({choices:[{message:{content:JSON.stringify(value)}}]}));
}
async function approve(body:object) {
  const response=await post(body);
  expect(response.error).toBeUndefined();
  expect(response.quote.estimate.upper).toBeGreaterThan(0);
  expect(JSON.stringify(response)).not.toContain("only-test-secret");
  return {...body,approval:response.quote.ticket,confirmed:true};
}
function start(id:string) {
  runCreationAgent(id,0,{type:"start",accountId:"acc",skuId:"sku",brief:"做个开箱体验"});
  return {id,revision:1,task:"intent"};
}

it("quotes the DeepSeek account model without sending a generation request", async () => {
  await saveAIConnection("deepseek", "mock-only-secret", "");
  const before = fetchMock.mock.calls.length;
  const result = await post({ ...start("deepseek-price"), provider: "deepseek" });
  expect(result.quote.model).toBe("deepseek-flash");
  expect(result.quote.estimate.upper).toBeGreaterThan(0);
  expect(fetchMock.mock.calls).toHaveLength(before);
});

it("requires a single-use quote for the actual model, task, price and revision",async()=>{
  const body=start("advice");
  const accepted=await approve(body);
  expect((await post({...body,confirmed:true})).error).toMatch(/报价/);
  expect((await post({...body,provider:"sand"})).error).toMatch(/文字/);
  await settings("qwen-max");
  expect((await post(accepted)).error).toMatch(/报价/);
  await settings("unpriced");
  expect((await post(body)).error).toMatch(/单价/);
  await settings();
  store().exec("UPDATE accounts SET cap=0");
  expect((await post(await approve(body))).error).toMatch(/预算/);
  store().exec("UPDATE accounts SET cap=1000");
  expect(fetchMock).not.toHaveBeenCalled();
  expect(spending()).toHaveLength(0);
  const next=await approve(body);
  answer({format:"drama",reason:"有剧情冲突"});
  const results=await Promise.all([post(next),post(next)]);
  expect(results.filter(r=>r.result?.format==="drama")).toHaveLength(1);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(runCreationAgent(body.id,0,{type:"resume"}).session.format).toBe("ugc");
});

it("rejects expired prices, changed materials and credentials without sending",async()=>{
  const body=start("expired");
  const count=fetchMock.mock.calls.length;
  const expired=await approve(body);
  const clock=vi.spyOn(Date,"now").mockReturnValue(Date.now()+301000);
  try { expect((await post(expired)).error).toMatch(/报价/); }
  finally { clock.mockRestore(); }
  const changed=await approve(body);
  await saveAIConnection("qwen","different-dummy","qwen-plus");
  expect((await post(changed)).error).toMatch(/报价/);
  await settings();
  const stale=await approve(body);
  runCreationAgent(body.id,1,{type:"answer",text:"主持人"});
  expect((await post(stale)).error).toMatch(/对话已更新/);
  expect(fetchMock).toHaveBeenCalledTimes(count);
});

it("keeps an unknown charge and blocks resubmission even with a fresh quote",async()=>{
  const body=start("timeout");
  const count=fetchMock.mock.calls.length;
  fetchMock.mockRejectedValueOnce(new Error("aborted"));
  expect((await post(await approve(body))).error).toContain("结果未知");
  expect((await post(await approve(body))).error).toContain("未重复发送");
  expect(fetchMock).toHaveBeenCalledTimes(count+1);
  expect(spending()[0].state).toBe("pending");
});

it("uses the same adapter for selected ideas, locked script, review and approved storyboard",async()=>{
  const {id}=start("project");
  let revision=1;
  for (const text of ["店员","找不到杯子","拿起杯子","看详情"])
    runCreationAgent(id,revision++,{type:"answer",text});
  const concept=await approve({id,revision,task:"concept"});
  answer({directions:["从找杯子开始","直接拿起白色杯子"]});
  const ideas=(await post(concept)).result;
  expect(ideas.mode).toBe("api");
  expect(ideas.ideaModel).toBe("qwen-plus");
  runCreationAgent(id,ideas.session.revision,{type:"confirm",proof:ideas.proof,concept:1});
  expect(readProduction(id).script[0].action).toContain("直接拿起");
  const options={skill:"sales",seconds:30};
  const script={id,revision:1,task:"script",options};
  const before=fetchMock.mock.calls.length;
  answer({});
  expect((await post(await approve(script))).error).toContain("未交付");
  expect(readProduction(id).revision).toBe(1);
  expect(fetchMock).toHaveBeenCalledTimes(before+1);
  answer(Object.fromEntries([1,2,3].map(i=>["B"+i,{action:"展示杯子",A1:"第一句。",A2:"第二句。"}])));
  const preview=await post(await approve(script));
  expect(preview.error).toBeUndefined();
  expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body).messages[0].content).toContain("JSON Schema");
  await post({id,revision:1,action:"confirm-director",ticket:preview.result.ticket,confirmed:true});
  const board={id,revision:2,task:"board",options};
  expect((await post(board)).error).toContain("评审");
  answer({});
  expect((await post(await approve({id,revision:2,task:"review"}))).error).toContain("五项");
  expect((await post(board)).error).toContain("评审");
  answer({verdicts:JUDGE_IDS.map(judge=>({judge,issues:[]})),rewrites:[]});
  const review=await post(await approve({id,revision:2,task:"review"}));
  expect(review.result.mode).toBe("api");
  await post({action:"decide-script-review",id,revision:2,reviewId:review.result.id,selected:[]});
  answer(Object.fromEntries(Array.from({length:6},(_,i)=>["S0"+(i+1),"展示杯子"+i])));
  const planned=await post(await approve(board));
  expect(planned.result.shots).toHaveLength(6);
  expect(readProduction(id).shots).toHaveLength(0);
});

it("bills rewrite and verification separately and never replays the writer",async()=>{
  const draft:Production={id:"repair",accountId:"acc",skuId:"sku",revision:1,title:"试用",format:"ugc",
    inputs:{presenter:"店员",problem:"找不到杯子",demo:"拿起杯子",cta:"看详情"},refs:["p"],shots:[],
    script:["开场。","演示。","详情。"].map(lineA=>({action:"展示杯子",lineA,lineB:""}))};
  draft.shots=seedStoryboard(draft,[{id:"p",name:"杯",role:"product",skuId:"sku",extension:"png",mime:"image/png"}],30);
  draft.shots.forEach((shot,i)=>{shot.direction=["拧开黑色旋盖","主人用力旋开瓶盖","倒入冰杯","展示白色杯身","演员放下杯子","镜头停留在杯口"][i];});
  saveProduction(draft,0);
  const body={task:"repair",id:draft.id,revision:1};
  const count=fetchMock.mock.calls.length;
  answer({S2:"主人稳住瓶身，将瓶口移向冰杯。"});
  const second=await post(await approve(body));
  expect(second.error).toBeUndefined();
  expect(second.quote.kind).toBe("改稿复查");
  expect(fetchMock).toHaveBeenCalledTimes(count+1);
  expect(readProduction(draft.id).revision).toBe(1);
  answer({pass:true,reason:""});
  const preview=await post({...body,approval:second.quote.ticket,confirmed:true});
  expect(preview.result.edits[0].index).toBe(1);
  expect(fetchMock).toHaveBeenCalledTimes(count+2);
  expect(spending().slice(0,2).map(v=>v.kind)).toEqual(["改稿复查","画面返工"]);
  expect(readProduction(draft.id).shots[1].direction).toContain("旋开");
});

it("binds the quote to the selected text model and rejects disabled or media IDs", async () => {
  const ids = ["doubao-seed-2-1-lite-260915", "doubao-seed-2-1-pro-260915", "doubao-seedance-2-0-mini-260615"];
  await saveAIConnection("doubao", "model-test-key", ids[0], "", undefined, ids);
  const body = { ...start("model-choice"), provider: "doubao", model: ids[1] };
  const before = fetchMock.mock.calls.length;
  const {quote} = await post(body);
  expect(quote.model).toBe(ids[1]);
  expect((await post({...body, approval:quote.ticket, confirmed:true, model:ids[0]})).error).toMatch(/报价/);
  expect((await post({...body, model:ids[2]})).error).toMatch(/未启用/);
  await saveAIConnection("doubao", "", ids[0], "", undefined, [ids[0]]);
  expect((await post({...body, approval:quote.ticket, confirmed:true})).error).toMatch(/未启用/);
  expect(fetchMock.mock.calls).toHaveLength(before);
});

it("quotes and routes a non-default DeepSeek version using the Ark key and not the direct provider", async () => {
  const model = "deepseek-v4-1-flash-economy-261017";
  const seed = "doubao-seed-2-1-lite-260915";
  await saveAIConnection("doubao", "ark-mock-key", seed, "", undefined, [seed,model]);
  const body = {...start("ark-routing"), provider:"doubao", model};
  const count = fetchMock.mock.calls.length;
  const quote = (await post(body)).quote;
  expect(quote.estimate.source).toContain("volcengine.com");
  expect(quote.estimate.upper).toBeGreaterThan(0);
  expect(fetchMock).toHaveBeenCalledTimes(count);
  answer({format:"drama",reason:"有剧情冲突"});
  expect((await post({...body,approval:quote.ticket,confirmed:true})).result.format).toBe("drama");
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  expect(url).toBe("https://ark.cn-beijing.volces.com/api/v3/chat/completions");
  expect(init.headers.Authorization).toBe("Bearer ark-mock-key");
  expect(JSON.parse(init.body).model).toBe(model);
  expect(JSON.parse(init.body)).not.toHaveProperty("thinking");
  expect(JSON.parse(init.body).max_completion_tokens).toBe(4096);
  expect(JSON.parse(init.body)).not.toHaveProperty("max_tokens");
});

it("checks partner capabilities and rates server side, then persists, quotes and routes the exact Bailian ID", async () => {
  const model = "partner/third-party-v3";
  const workspace = "demo-space";
  const seed = "qwen4-max";
  await saveAIConnection("qwen","bailian-mock-key",seed,workspace,null,[seed]);
  const save = {action:"save-ai-connection",key:"",model:seed,workspace,enabledModels:[seed,model]};
  const spoof = {...save,directoryRates:{[model]:{input:1,output:1,currency:"CNY"}}};
  expect((await post(spoof)).error).toMatch(/报价/);
  const price = (input:number,output:number) => ({prices:[
    {type:"input_token",price:String(input),price_unit:"每百万tokens"},
    {type:"output_token",price:String(output),price_unit:"每百万tokens"},
  ]});
  const partner = {model,capabilities:["TG","Reasoning"],inference_metadata:{response_modality:["Text"]},
    prices:[price(2,6),price(4,12)]};
  const models = [partner,{...partner,model:"vectors",capabilities:["ME"]},
    {...partner,model:"media",inference_metadata:{response_modality:["Video"]}},
    {...partner,model:"no-output",prices:[{prices:price(1,3).prices.slice(0,1)}]},
    {...partner,model:"wrong-unit",prices:[{prices:price(1,3).prices.map(p=>({...p,price_unit:"每千tokens"}))}]},
    {...partner,model:"free",prices:[price(0,0)]}];
  fetchMock.mockResolvedValueOnce(Response.json({success:true,output:{models,page_size:100,total:models.length}}));
  const listed = await post({action:"list-ai-models"});
  expect(Object.keys(listed.directoryRates)).toEqual([model]);
  expect(listed.directoryRates[model]).toMatchObject({currency:"CNY",input:4,output:12});
  expect((await post({...save,workspace:"another-space"})).error).toMatch(/报价/);
  expect((await post({...save,key:"another-key"})).error).toMatch(/报价/);
  expect((await post(spoof)).directoryRates).toEqual(listed.directoryRates);
  const body = {...start("bailian-routing"),model};
  const count = fetchMock.mock.calls.length;
  const quote = (await post(body)).quote;
  expect(quote.estimate.basis).toContain("百炼目录");
  expect(quote.estimate.upper).toBeGreaterThan(12 * 4096 / 1000000);
  expect(fetchMock).toHaveBeenCalledTimes(count);
  answer({format:"drama",reason:"有剧情冲突"});
  expect((await post({...body,approval:quote.ticket,confirmed:true})).result.format).toBe("drama");
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  expect(url).toBe("https://demo-space.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions");
  expect(init.headers.Authorization).toBe("Bearer bailian-mock-key");
  expect(JSON.parse(init.body).model).toBe(model);
  expect(JSON.parse(init.body)).not.toHaveProperty("enable_thinking");
  await post({...save,enabledModels:[seed]});
  expect((await post(body)).error).toMatch(/未启用/);
});
