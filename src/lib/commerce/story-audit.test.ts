import { describe, expect, it } from "vitest";
import { applyTextEdits, auditStory, planStoryRepair } from "./story-audit";
import { productRules } from "./product-rules";
import { seedScript, type Production } from "./storyboard";
import { studioShot } from "./studio";
import { assertShotReady } from "./shot-check";
import type { Dossier } from "./compiler";

const coffee: Dossier = { id:"coffee",sku:"A",name:"冷萃",facts:"深棕瓶、白色标签、黑色旋盖",category:"food",
  claims:"",evidence:"",guardrails:"",audience:"" };
function sample(...actions: string[]): Production {
  return { accountId:"a", skuId:coffee.id, id:"p",revision:1, format:"ugc",inputs:{},title:"演练",refs:["prod"],
    script: [{action:"出场",lineA:"原话",lineB:""}],
    shots:actions.map((direction,i)=>({id:String(i),beat:0,assetId:"prod",refs:["prod"],framing:"fit",seconds:5,direction})) };
}
describe("rules from the selected SKU",()=>{
  it("avoids bag assumptions and ignores names and competitor text",()=>{
    expect(productRules(coffee).pack).toBe("bottle");
    for (const facts of ["未确认袋装","白色标签","玻璃瓶，附独立小袋"]) {
      const item = {...coffee,facts,name:"袋装",claims:"袋装"};
      expect(productRules(item).pack).toBeUndefined();
      expect(seedScript("ugc",{demo:"演示"},item)[1].action).not.toMatch(/开袋|拧开/);
    }
    expect(seedScript("drama",{resolution:"手持冷萃"},coffee)[2].action).toContain("瓶身");
    expect(auditStory(sample("撕开包装"), {...coffee,facts:"独立袋装"})).toHaveLength(0);
  });
  it.each([["无拉链","拉开拉链"],["纯手动","插电启动"],["易拉罐","拧开瓶盖"],["袋装","拧开瓶盖"]])("checks %s", (facts,action)=>{
    const plan = planStoryRepair(sample(action),{...coffee,facts});
    expect(plan.edits).toHaveLength(1);
    expect(plan.remaining).toEqual([]);
  });
  it("treats explicit limits as literals, including negated examples",()=>{
    const d={...coffee,guardrails:"保留标签；禁拍动作：倒置、浸水"};
    expect(auditStory(sample("避免倒置，不要浸水","撕开外包装","不撕开包装"),d)).toEqual([]);
    expect(()=>assertShotReady(sample("手持"),sample("手持").shots[0],d,"商品浸水")).toThrow("浸水");
  });
});
it("resets after closing, switches props, and prioritizes observed states over plans",()=>{
  expect(auditStory(sample("拧开瓶盖","拧回瓶盖","再次拧开瓶盖","换一瓶重新拧开瓶盖"),coffee)).toEqual([]);
  const draft=sample("拧开瓶盖","再次拧开瓶盖");
  expect(auditStory(draft,coffee)[0].reason).toMatch(/第 1 镜/);
  draft.shots[1].handoff={ mode:"cut", versionId:"v",shotId:"0",state:"瓶盖尚未拧开",result:"missing" };
  expect(auditStory(draft,coffee)).toEqual([]);
  draft.shots[1].direction="倒入冰杯";
  expect(auditStory(draft,coffee)[0]).toMatchObject({blocking:false,field:"画面"});
});
it("flags hand and ownership jumps without inventing a fix",()=>{
  for (const scene of [sample("左手持瓶","右手握住瓶身"),sample("A 把杯子交给 B","A 又把杯子放回桌面")]) {
    const plan=planStoryRepair(scene,coffee);
    expect(plan.remaining[0]?.blocking).toBe(false);
    expect(plan.edits).toEqual([]);
  }
});
it("leaves speech, selected versions and custom frame notes intact and reverses cleanly",()=>{
  const draft=sample("拧开瓶盖","撕开包装","再次拧开瓶盖");
  draft.script[0].lineA="撕开包装";
  const spec=studioShot(draft,draft.shots[1]);
  draft.studio={cast:[],shots:{"1":{...spec,frame:{...spec.frame,notes:"稳住瓶身"}}}};
  const {edits,remaining}=planStoryRepair(draft,coffee);
  expect(edits).toHaveLength(2);
  expect(remaining.map(x=>x.field)).toEqual(["台词 A","配音 A"]);
  const next=applyTextEdits(draft,edits);
  expect(next.shots[1].direction).toBe("稳住瓶身");
  expect(next.script).toEqual(draft.script);
  expect(applyTextEdits(next,edits,true)).toEqual(draft);
});
it("calls out a cap returning without a closing action and duplicated performances",()=>{
  const draft=sample("拧开黑色旋盖","倒入杯中","倒入杯中","黑色旋盖紧闭");
  const rows=auditStory(draft,coffee);
  expect(rows.map(r=>r.index)).toEqual([2,3]);
  expect(planStoryRepair(draft,coffee).edits).toHaveLength(0);
  expect(auditStory(sample("拧开瓶盖","重新盖上瓶盖","再拧开瓶盖"),coffee)).toEqual([]);
});
