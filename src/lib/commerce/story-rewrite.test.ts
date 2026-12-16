import { expect,it,vi } from "vitest";
import type { Dossier } from "./compiler";
import { auditStory, planStoryRepair, applyTextEdits } from "./story-audit";
import { rewriteStory } from "./story-rewrite";
import { seedStoryboard, seedScript, type Production } from "./storyboard";
import { defaultStudio,studioShot } from "./studio";
import { shotIssues } from "./shot-check";
import { sequencePlan } from "./sequence-plan";

const product:Dossier={id:"a",name:"冷萃",category:"food",facts:"深棕瓶、黑色旋盖",guardrails:"不添加功效",audience:"",sku:"A",claims:"",evidence:""};
function draft(...text:string[]):Production {
  return {id:"p",skuId:"a",accountId:"a",revision:1,format:"drama",refs:["a"],title:"冷萃",inputs:{lead:"主人准备冰咖啡",opponent:"客人提前按门铃"},
    script:[{action:"举起冰杯",lineA:"先看这里",lineB:""}],
    shots:text.map((direction,i)=>({id:"s"+i,beat:0,seconds:5,direction,assetId:"a",framing:"fit",refs:["a"]}))};
}
it("keeps the action whole, checks the lead-in and undoes the edit",()=>{
  const d=draft("主人拧开瓶盖","主人将黑色旋盖对准瓶口，准备开启。","主人用力旋开瓶盖，特写旋盖。");
  const plan=planStoryRepair(d,product);
  expect(plan.edits[0].after).toEqual("主人展示已打开的瓶口，特写旋盖。");
  expect(plan.remaining.some(i=>i.index===1)).toBe(true);
  expect(applyTextEdits(applyTextEdits(d,plan.edits),plan.edits,true)).toEqual(d);
});
it("checks the full context, retries a rejected draft and protects all other fields",async()=>{
  const d=draft("拧开黑色旋盖","主人用力旋开瓶盖","倒入冰杯");
  const ask=vi.fn().mockResolvedValueOnce('{"S2":"主人看向窗外，呼吸空气。"}')
    .mockResolvedValueOnce('{"pass":false,"reason":"没有衔接倒入动作"}')
    .mockResolvedValueOnce('{"S2":"主人稳住瓶身，将瓶口移向冰杯。"}')
    .mockResolvedValueOnce('{"pass":true,"reason":""}');
  const result=await rewriteStory(d,product,ask);
  expect(result.attempts).toHaveLength(2);
  expect(ask.mock.calls[2][1]).toContain("没有衔接倒入动作");
  expect(result.edits.map(e=>e.index)).toEqual([1]);
  expect(result.remaining).toBe(0);
  expect(d.shots[1].direction).toContain("旋开");
});
it("stops on malformed answers, extra fields, new conflicts and failed review",async()=>{
  for(const raw of ['not json','{"S1":"删除镜头","S2":"主人展示已打开的瓶口"}','{"S2":"主人用力旋展示已经打开的瓶口"}','{"S2":"主人重新旋开黑色旋盖"}','{"S2":"主人举起瓶身，添加功效说明。"}']){
    const ask=vi.fn().mockResolvedValue(raw);
    const result=await rewriteStory(draft("拧开瓶盖","主人用力旋开瓶盖"),product,ask);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(result.edits).toEqual([]);
  }
});
it("identifies long holds, cold steam, and named actors moving a prop",()=>{
  const d=draft("镜头特写小乔右手，她正握着早餐杯。","指着阿乐右手上拿着的早餐杯","定格在杯子","定格在杯子。","冰咖啡热气升腾");
  d.inputs={actorA:"阿乐",actorB:"小乔"};
  expect(auditStory(d,product).map(f=>f.index)).toEqual([1,3,4]);
  d.shots[1].direction="小乔递给阿乐，阿乐右手拿着杯子";
  expect(auditStory(d,product).some(f=>f.index===1)).toBe(false);
});
it("follows only unpinned camera moves and still blocks mixed directions and positive claims",()=>{
  const d=draft("镜头拉远，未添加任何功效说明","镜头固定，跟随手部焦点");
  const s=d.shots[0];
  expect(shotIssues(d,s,product)).toEqual([]);
  expect(studioShot(d,s).motion.move).toBe("pull");
  expect(studioShot(d,d.shots[1]).motion.move).toBe("still");
  d.studio=defaultStudio(d,[]);
  d.studio.shots.s0=studioShot(d,s);
  d.studio.shots.s0.motion={move:"push",notes:""};
  expect(shotIssues(d,s,product)[0]).toContain("缓慢推近");
  d.studio.shots.s0.motion.auto=true;
  s.direction="固定机位，镜头拉远，未添加任何功效说明但承诺减脂";
  expect(shotIssues(d,s,product).some(x=>x.includes("首帧要求"))).toBe(true);
  d.studio.shots.s0.frame.notes=s.direction;
  expect(shotIssues(d,s,product)).toHaveLength(2);
});
it("plans all long cuts with character labels and role-specific intent",()=>{
  const d=draft();
  expect(defaultStudio(d,[]).cast.map(c=>c.name)).toEqual(["主人","客人"]);
  d.inputs={...d.inputs,setting:"厨房",resolution:"倒进杯中"};
  d.script=seedScript(d.format,d.inputs,product);
  expect(d.script.filter(b=>b.lineA)).toHaveLength(4);
  for(const seconds of [30,60,90]){
    d.shots=seedStoryboard(d,[{id:"a",role:"product",skuId:"a",name:"图",mime:"image/png",extension:"png"}],seconds);
    const plan=sequencePlan(d);
    expect(plan.at(-1)?.to).toBe(seconds);
    expect(new Set(plan.map(p=>p.purpose)).size).toBe(plan.length);
  }
});
it("separates a result state from a request to perform the action again",()=>{
  const d=draft("拧开瓶盖","特写已开盖的瓶身","拿起瓶身，准备倾倒","倒入冰杯");
  expect(auditStory(d,product)).toEqual([]);
  d.shots[1].direction="重新用力旋开黑色旋盖";
  expect(auditStory(d,product).some(f=>f.blocking)).toBe(true);
});
it("keeps explicit negative clauses separate from positive instructions",()=>{
  const d=draft("确认无背面绣花展示","无容量或防漏承诺暗示","未添加任何功效说明","展示背部","无背面绣花展示，但承诺防漏");
  const p={...product,guardrails:"只有正面图，不承诺容量或防漏，不添加功效"};
  expect(d.shots.map(s=>shotIssues(d,s,p).length>0)).toEqual([false,false,false,true,true]);
});
it("only resolves an asset code automatically when it belongs to this shot",()=>{
  const d=draft("展示 presenter2 手持商品");
  expect(planStoryRepair(d,product).edits).toHaveLength(0);
  d.shots[0].refs.push("presenter2");
  expect(planStoryRepair(d,product).edits[0].after).toBe("展示 出镜人 手持商品");
});
