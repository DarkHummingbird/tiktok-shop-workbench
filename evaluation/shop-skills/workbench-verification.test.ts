// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Asset, Dossier } from "@/lib/commerce/compiler";
import { directText, sources } from "@/lib/commerce/director";
import { directorSummary, type Director } from "@/lib/commerce/director-plan";
import { auditStory } from "@/lib/commerce/story-audit";
import { shotIssues } from "@/lib/commerce/shot-check";
import { seedStoryboard, shotLines, type Production } from "@/lib/commerce/storyboard";

type Take = {key:string;skill:Director["skill"];sha:string;calls:{response:string}[]};
type Brief = Pick<Production,"format"|"inputs"|"script"> & {seconds:number;assets:Asset[];product:Dossier};

it("replays the 24 operator previews from recorded local text without a network or paid model",async()=>{
  const folder="evaluation/shop-skills/reports/";
  const report=JSON.parse(readFileSync(folder+"director-20261215.json","utf8"));
  const {inputs}=JSON.parse(readFileSync(folder+"sku-142be12dd6b82654.json","utf8")).current;
  const results=[];
  for (const row of report.rescore as Take[]) {
    const {format,inputs:brief,script,seconds,assets,product}=inputs[row.key] as Brief;
    const config={skill:row.skill,seconds};
    const base:Production={id:row.key,skuId:product.id,accountId:"offline",title:row.key,revision:1,
      format,inputs:brief,script,refs:assets.map(a=>a.id),shots:[]};
    const calls=[...row.calls];
    const ask=async()=>calls.shift()!.response;
    expect(row.sha).toBe(sources[row.skill][1]);
    const written=await directText(base,product,assets,"中文",config,"script",ask);
    const draft=await directText(written,product,assets,"中文",config,"board",ask);
    expect(calls).toHaveLength(0);
    const locks=(shots:Production["shots"])=>shots.map(({seconds,beat,assetId,refs})=>({seconds,beat,assetId,refs}));
    expect(locks(draft.shots)).toEqual(locks(seedStoryboard(base,assets,seconds)));
    for (const [i,beat] of written.script.entries()) for (const role of ["lineA","lineB"] as const)
      expect(draft.shots.filter(s=>s.beat===i).map(s=>shotLines(s,draft.script)[role]).join("")).toBe(beat[role]);
    const blocks=draft.shots.map(s=>shotIssues(draft,s,product)).filter(x=>x.length);
    const summary=directorSummary(draft);
    results.push({key:row.key,skill:row.skill,draft,issues:auditStory(draft,product),blocks,summary});
  }
  expect(new Set(results.map(r=>r.key+r.skill)).size).toBe(24);
  if(process.env.SHOP_DIRECTOR_REPORT)
    writeFileSync(process.env.SHOP_DIRECTOR_REPORT,JSON.stringify(results),{flag:"wx"});
});
