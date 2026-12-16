// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { confirmDirector, previewDirector } from "./director-store";
import { directorStart, readDirector, scheduleSpeech, shotLedger, syncDirectedSpeech } from "./director-plan";
import { directText, parseBeats, readSkill } from "./director";
import { decideScriptReview, runScriptReview } from "./script-review-store";
import { readProduction, saveProduction } from "./production-store";
import { seedStoryboard, shotLines, type Production } from "./storyboard";
import { skillHistory } from "./skill-history";
import { shotPrompts } from "./shot-prompts";
import { timelineInputSignature } from "./timeline-store";
import { auditStory } from "./story-audit";
import { store } from "./store";

const path = mkdtempSync(join(tmpdir(),"shop-director-test-"));
const director = {skill:"sales",seconds:30} as const;
const product = {id:"sku",sku:"C",name:"杯",category:"general",facts:"白色杯身",claims:"",evidence:"",audience:"",guardrails:""} as const;
const assets = [{id:"p",role:"product" as const,skuId:"sku",name:"杯",extension:"png",mime:"image/png"}];
const base:Production = {id:"direct",accountId:"acc",skuId:"sku",revision:1,title:"测试",format:"ugc",
  inputs:{presenter:"店员",problem:"找不到杯子",demo:"拿起杯子",cta:"看详情"},refs:["p"],shots:[],
  script:["开场。第二句。","演示。","详情。"].map(lineA=>({action:"展示杯子",lineA,lineB:""}))};
const written = JSON.stringify(Object.fromEntries(base.script.map((b,i)=>["B"+(i+1),{action:b.action,A1:"第一句。",A2:"第二句。"}])));
beforeAll(()=>{
  vi.stubEnv("APP_DATA_DIR",path);
  const db=store();
  db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("acc","测试","general","US","中文","自然",0);
  db.prepare("INSERT INTO dossiers VALUES (@id,@sku,@name,@category,@audience,@facts,@claims,@evidence,@guardrails)").run(product);
  db.prepare("INSERT INTO assets VALUES (@id,@name,@role,@skuId,@extension,@mime)").run(assets[0]);
});
afterAll(()=>{
  vi.restoreAllMocks();
  store().close();
  vi.unstubAllEnvs();
  rmSync(path,{recursive:true,force:true});
});

it("pins both Skills, validates output keys and rejects unsafe options",()=>{
  expect(readSkill("sales")).toContain("selling-point-storyboard");
  expect(readSkill("cinema")).toContain("ai-storyboard-director");
  expect(()=>readDirector({skill:"unknown",seconds:30})).toThrow();
  expect(()=>readDirector({...director,seconds:91})).toThrow();
  expect(()=>parseBeats('{"B1":{"action":"x","A1":"x","id":"p"}}',[["A1"]],false)).toThrow();
  expect(()=>parseBeats('{"B1":{"action":"x","A1":1}}',[["A1"]],false)).toThrow();
});

it("keeps the saved version through failed, stale or unconfirmed proposals and requires a review decision",async()=>{
  const ask = vi.fn().mockResolvedValue(written);
  const client={ask,model:"mock",provider:"qwen" as const};
  saveProduction(base,0);
  const preview=()=>previewDirector(base.id,1,director,"script",client);
  const first=await preview();
  expect(readProduction(base.id).script).toEqual(base.script);
  const change=store().prepare("UPDATE dossiers SET facts=? WHERE id='sku'");
  change.run("有变更");
  expect(()=>confirmDirector(base.id,1,first.ticket)).toThrow("资料");
  change.run(product.facts);
  const next=await preview();
  expect(()=>confirmDirector(base.id,1,first.ticket)).toThrow("过期");
  const saved=confirmDirector(base.id,1,next.ticket);
  expect(saved.revision).toBe(2);
  expect(()=>confirmDirector(base.id,1,next.ticket)).toThrow();
  await expect(preview()).rejects.toThrow();
  const board=()=>previewDirector(base.id,2,director,"board",client);
  await expect(board()).rejects.toThrow("评审");
  const review=runScriptReview(base.id,2);
  await expect(board()).rejects.toThrow("评审意见");
  decideScriptReview(base.id,review.id,2,[]);
  ask.mockResolvedValue("{}");
  await expect(board()).rejects.toThrow("未交付");
  expect(readProduction(base.id).shots).toHaveLength(0);
  ask.mockResolvedValue(JSON.stringify(Object.fromEntries(Array.from({length:6},(_,i)=>["S0"+(i+1),"动作"+i]))));
  const plan=await board();
  const result=confirmDirector(base.id,2,plan.ticket);
  expect(result.shots).toHaveLength(6);
  expect(result.shots[1].dialogue?.lineA).toBe("第二句。");
  expect(result.shots.every(s=>s.refs.includes("p"))).toBe(true);
  expect(result.script).toEqual(saved.script);
  await expect(previewDirector(base.id,3,director,"script",client)).rejects.toThrow();
  expect(skillHistory(base.id).filter(r=>r.status==="已确认")).toHaveLength(2);
});

it("keeps speaker order across a long cut and leaves manual overrides alone",()=>{
  const draft={...base,director};
  draft.shots=scheduleSpeech(draft,seedStoryboard(draft,assets,90));
  expect(draft.shots).toHaveLength(12);
  expect(draft.shots.map(s=>shotLines(s,draft.script).lineA).join("")).toBe(base.script.map(b=>b.lineA).join(""));
  const changed={...draft,script:base.script.map(b=>({...b,lineA:"调整。"}))};
  expect(syncDirectedSpeech(draft,changed).shots[0].dialogue?.lineA).toBe("调整。");
  draft.shots[0].dialogue!.lineA="手工台词";
  expect(syncDirectedSpeech(draft,changed).shots[0].dialogue?.lineA).toBe("手工台词");
});

it("follows a transfer, detects unshown switches and uses observed endings before planned ones",()=>{
  const draft:Production={...base,format:"skit",director,inputs:{actorA:"阿乐",actorB:"小乔",setup:"杯子呢",punchline:"你右手上呢",setting:"客厅"}};
  draft.shots=seedStoryboard(draft,assets,30);
  const [one,two,three]=draft.shots;
  one.direction="阿乐右手持杯，递给小乔";
  two.direction="小乔左手接过杯子";
  three.direction="阿乐右手举起杯子";
  expect(shotLedger(draft)[2].warnings[0]).toContain("小乔");
  expect(shotPrompts(draft,three,product,assets).image).toContain("小乔左手持杯");
  const sig=timelineInputSignature(draft,three,"studio");
  two.plannedEnd="两人转身";
  expect(directorStart(draft,three)[0]).toContain("两人转身");
  expect(timelineInputSignature(draft,three,"studio")).not.toEqual(sig);
  three.handoff={shotId:two.id,versionId:"real",result:"early",state:"杯已放下",mode:"cut"};
  expect(shotLedger(draft)[2].start).toBe("杯已放下");
  expect(directorStart(draft,three)).toEqual([]);
  expect(shotPrompts(draft,three,product,assets).video).toContain("杯已放下");
  expect(directorStart({...draft,director:undefined},two)).toEqual([]);
});

it("tracks the lid and drink separately, resets on scene change and ignores dialogue",()=>{
  const draft:Production={...base,director,shots:seedStoryboard(base,assets,30)};
  const [one,two,three]=draft.shots;
  one.direction="主人拧开瓶盖";
  two.direction="冷萃倒入冰杯";
  two.dialogue={lineA:"我已经喝完了",lineB:""};
  three.direction="转场到客厅";
  expect(shotLedger(draft)[2].start).toBe("瓶盖已开，杯中已有饮品");
  expect(shotLedger(draft)[2].end).toBe("转场到客厅");
});

it("keeps stage sounds out of speech, preserving literal operator text",()=>{
  const raw=JSON.stringify({B1:{action:"开门",A1:"快来。（急促的敲门声）",A2:"（无台词，仅呼吸声）"}});
  expect(parseBeats(raw,[["A1","A2"]],false)[0].lineA).toBe("快来。");
  const original=[{action:"",lineA:"快来。（急促的敲门声）",lineB:""}];
  expect(parseBeats(raw,[["A1","A2"]],false,original)[0].lineA).toBe(original[0].lineA);
});

it("does not lose other shots when a beat is manually removed",()=>{
  const draft={...base,director};
  const shots=seedStoryboard(draft,assets,30).filter(s=>s.beat!==1);
  expect(scheduleSpeech(draft,shots)).toHaveLength(shots.length);
});

it("does not voice another character’s labelled answer and flags unsupported features",()=>{
  const raw=JSON.stringify({B1:{action:"对话",A1:"小乔：我不信。",B1:"小乔：（无辜地）杯子防烫吗？"}});
  const [beat]=parseBeats(raw,[["A1","B1"]],false,[],{actorA:"阿乐",actorB:"小乔"});
  expect(beat).toEqual({action:"对话",lineA:"",lineB:"杯子防烫吗？"});
  const draft={...base,director,script:[beat]};
  expect(auditStory(draft,product).some(i=>i.phrase==="防烫")).toBe(true);
  expect(auditStory(draft,{...product,facts:"防烫"})).toHaveLength(0);
});

it("tracks two different objects concurrently and handles passive opening",()=>{
  const draft:Production={...base,director,shots:seedStoryboard(base,assets,30)};
  draft.shots[0].direction="店员左手持冷萃瓶右手握冰杯";
  draft.shots[1].direction="黑色旋盖被旋开，冷萃注入装满冰块的杯中";
  expect(shotLedger(draft)[2].start).toBe("店员左手持瓶，店员右手持杯，瓶盖已开，杯中已有饮品");
});

it("asks once for a fresh board on repeated frames, keeping the original script",async()=>{
  const raw=(unique:boolean)=>JSON.stringify(Object.fromEntries(Array.from({length:6},(_,i)=>["S0"+(i+1),unique?"新画面"+i:"相同画面"])));
  const ask=vi.fn().mockResolvedValueOnce(raw(false)).mockResolvedValueOnce(raw(true));
  const result=await directText(base,product,assets,"中文",director,"board",ask);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(result.shots[2].direction).toBe("新画面2");
  expect(result.script).toEqual(base.script);
});

it("does not attribute a cup to the person being pointed at",()=>{
  const draft:Production={...base,format:"skit",director,inputs:{actorA:"阿乐",actorB:"小乔",setup:"杯子呢",punchline:"你右手上呢"}};
  draft.shots=seedStoryboard(draft,assets,30);
  draft.shots[0].direction="阿乐右手持杯，身体前倾指向小乔";
  draft.shots[1].direction="阿乐右手持杯身体前倾指向小乔，小乔双手抱胸";
  draft.shots[2].direction="小乔空无一物的右手，阿乐看她";
  draft.shots[3].direction="阿乐右手紧握杯子强调放在桌上";
  expect(shotLedger(draft)[3].end).toBe("阿乐右手持杯");
  expect(shotLedger(draft)[1].end).toBe("阿乐右手持杯");
  expect(auditStory(draft,product).filter(i=>i.index<3)).toEqual([]);
});
