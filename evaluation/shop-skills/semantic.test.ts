// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { expect,it } from "vitest";
import { applyTextEdits, planStoryRepair } from "@/lib/commerce/story-audit";
import type { Dossier } from "@/lib/commerce/compiler";
import type { Production } from "@/lib/commerce/storyboard";

it("rechecks the last model answers without rewriting the benchmark or replacing any media",()=>{
  const previous = JSON.parse(readFileSync(new URL("./reports/5af916bfebcca084.json",import.meta.url),"utf8"));
  const inputs = Object.fromEntries(previous.inputs.story);
  const results=[];
  for (const row of previous.rows) {
    if(row.job.stage!=="story") continue;
    const source=inputs[row.job.case];
    const draft:Production={id:"test",skuId:source.product.id,accountId:"test",title:"回放",format:source.format,
      revision:1,inputs:source.inputs,script:source.script,refs:source.assets.map((a:{id:string})=>a.id),
      shots:row.after.answer.shots.map((s:{beat:number;direction:string;seconds:number;refs:string[];lineA:string;lineB:string},i:number)=>({
        id:String(i+1),beat:s.beat-1,direction:s.direction,seconds:s.seconds,refs:s.refs,assetId:s.refs[0],
        framing:"fit",dialogue:{lineA:s.lineA,lineB:s.lineB},
      }))};
    const product:Dossier=source.product;
    const plan=planStoryRepair(draft,product);
    const proposed=applyTextEdits(draft,plan.edits);
    expect(applyTextEdits(proposed,plan.edits,true)).toEqual(draft);
    expect(proposed.shots.map(s=>({...s,direction:""}))).toEqual(draft.shots.map(s=>({...s,direction:""})));
    results.push({scenario:row.job.case,skill:previous.labels[row.job.version],shots:draft.shots.length,...plan});
  }
  expect(results).toHaveLength(24);
  expect(results.reduce((n,r)=>n+r.shots,0)).toBe(208);
  const cold=results.find(r=>r.scenario==="drama90" && r.skill==="卖点分镜");
  expect(cold?.edits.some(e=>e.place==="分镜" && e.index===5 && e.before.includes("撕开包装") && !e.after.includes("撕开"))).toBe(true);
  if(process.env.SHOP_SEMANTIC_REPORT)writeFileSync(process.env.SHOP_SEMANTIC_REPORT,JSON.stringify({
    source:"5af916bfebcca084",mode:"archived-text",results},null,2)+"\n",{flag:"wx"});
});
