import { expect, it } from "vitest";
import { addressedShot, playbooks, seedStoryboard, shotLines, type Production } from "./storyboard";
import type { Asset, Dossier, Format } from "./compiler";
import { continuityWarning, startInstruction } from "./continuity";
import { defaultStudio, studioShot } from "./studio";
import { shotPrompts } from "./shot-prompts";

const assets: Asset[] = [{ id:"prod", skuId:"s", role:"product", extension:"png", name:"杯子", mime:"image/png" }];
const dossier: Dossier = { id:"s", sku:"B", name:"水杯", category:"general", facts:"蓝盖白底", claims:"防漏",
  evidence:"", guardrails:"不展示背面", audience:"" };
function production(format: Format, seconds: number): Production {
  const script = playbooks[format].stages.map((action, i) => ({ action, lineA:"A"+i, lineB:"B"+i }));
  const draft = { format, script, inputs:{ actorA:"小林", actorB:"小明" } };
  return { ...draft, id:"p", revision:1, accountId:"a", skuId:"s", title:"试做", refs:["prod"],
    shots:seedStoryboard(draft,assets,seconds) };
}

it.each(Object.keys(playbooks) as Format[])("budgets every valid %s duration, preserving order and dialogue once",format=>{
  for(let seconds: number=playbooks[format].stages.length;seconds<=90;seconds++){
    const {shots,script}=production(format,seconds);
    expect(shots.reduce((sum,shot)=>sum+shot.seconds,0)).toBe(seconds);
    expect(shots.every(s=>s.seconds>=1 && s.seconds<=15)).toBe(true);
    expect(new Set(shots.map(s=>s.id)).size).toBe(shots.length);
    expect([...new Set(shots.map(s=>s.beat))]).toEqual(script.map((_,i)=>i));
    expect(shots.map(s=>shotLines(s,script)).filter(v=>v.lineA||v.lineB)).toEqual(script.map(({lineA,lineB})=>({lineA,lineB})));
    if(seconds===90) expect(shots).toHaveLength(12);
  }
});

it("routes later shot numbers without misreading the first digit",()=>{
  expect(addressedShot("第十二镜，调整运镜")).toEqual({ordinal:12,instruction:"调整运镜"});
  expect(addressedShot("第 24 个镜头: 光线")?.ordinal).toBe(24);
  expect(addressedShot("第二十一镜")?.ordinal).toBe(21);
});

it("keeps product facts, handoff and action when adding a camera note",()=>{
  const draft=production("skit",90);
  draft.studio=defaultStudio(draft,["actor-a","actor-b"]);
  const [first,shot]=draft.shots;
  const spec=studioShot(draft,shot);
  draft.studio.shots[shot.id]={...spec,motion:{move:"still",notes:"相机与杯口齐平"}};
  const note={result:"early",state:"杯盖已取下"} as const;
  first.observations={v1:note};
  shot.handoff={...note,mode:"cut",versionId:"v1",shotId:first.id};
  shot.plannedEnd="只剩一只杯子";
  const {image,video}=shotPrompts(draft,shot,dossier,assets,{provider:"doubao",model:"doubao-seedance-2-5-260628",mode:"fixture"});
  for(const word of [shot.direction,"固定机位","相机与杯口齐平","蓝盖白底","不展示背面","杯盖已取下","跳过","只剩一只杯子","【事件脚本】"])
    expect(video).toContain(word);
  expect(image).toContain("图 2");
  expect(video).not.toMatch(/防漏|图 2|1080|720p/);
  expect(continuityWarning(first,shot,"v1")).toBe("");
  expect(continuityWarning(first,shot,"v2")).toBeTruthy();
  expect(continuityWarning(undefined,shot,"v1")).toBeTruthy();
  expect(startInstruction({...shot.handoff,result:"missing"})).toContain("先补足");
});

it("keeps placeholder cast sheets local and only attaches a fully referenced cast", () => {
  const draft = production("skit", 30);
  const choice = { provider: "qwen", model: "qwen-image-3.0", mode: "fixture" } as const;
  for (const refs of [[], ["person-a"], ["person-a", "person-b"]]) {
    draft.studio = defaultStudio(draft, refs);
    const plan = shotPrompts(draft, draft.shots[0], dossier, assets, choice);
    expect(plan.useCast).toBe(refs.length === 2);
    expect(plan.image.includes("图 2")).toBe(plan.useCast);
    expect(shotPrompts(draft, draft.shots[0], dossier, assets).useCast).toBe(true);
  }
});
