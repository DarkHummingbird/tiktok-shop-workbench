// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { askOffline } from "./offline-rewrite";
import { rewriteStory } from "@/lib/commerce/story-rewrite";
import { applyTextEdits, auditStory } from "@/lib/commerce/story-audit";
import { shotIssues } from "@/lib/commerce/shot-check";
import type { Dossier } from "@/lib/commerce/compiler";
import type { Production } from "@/lib/commerce/storyboard";

type Group = { inputs: Record<string,{product:Dossier}>; rows:{
  job:{case:string;version:string}; flow?:{draft:Production}
}[] };

// Optional follow-up on the isolated text benchmark. Never take material from the Shop database.
it.skipIf(!process.env.SHOP_REWRITE_REPORT)("rechecks targeted model edits against immutable boards",async()=>{
  const report: Record<string,Group>=JSON.parse(readFileSync(process.env.SHOP_REWRITE_REPORT!,"utf8"));
  const output=[];
  for (const group of ["current","previous"]) {
    const {rows,inputs}=report[group];
    for (const row of rows) {
      if (!row.flow) continue;
      const draft=row.flow.draft, product=inputs[row.job.case].product;
      const issues=auditStory(draft,product);
      if (!issues.some(i=>i.field==="画面")) continue;
      const result=await rewriteStory(draft,product,askOffline);
      const next=applyTextEdits(draft,result.edits);
      expect(applyTextEdits(next,result.edits,true)).toEqual(draft);
      const remaining=auditStory(next,product);
      expect(result.remaining).toBe(remaining.length);
      const blocked=next.shots.flatMap((shot,i)=>shotIssues(next,shot,product).length?[i+1]:[]);
      output.push({group,job:row.job,issues,...result,remaining,blocked});
      console.log(group,row.job.case,row.job.version.slice(0,3),issues.length,result.edits.length,remaining.length);
    }
  }
  writeFileSync(process.env.SHOP_REWRITE_OUTPUT!,JSON.stringify(output,null,2)+"\n",{flag:"wx"});
},900000);
