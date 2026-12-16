// @vitest-environment node
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {it,expect} from "vitest";
import {directText,sources} from "@/lib/commerce/director";
import {askOffline} from "./offline-rewrite";
import {directorSummary} from "@/lib/commerce/director-plan";
import {planStoryRepair} from "@/lib/commerce/story-audit";
import {shotIssues} from "@/lib/commerce/shot-check";
import {shotLines,type Production} from "@/lib/commerce/storyboard";
import type {Dossier,Asset} from "@/lib/commerce/compiler";

const path = process.env.SHOP_WORKBENCH_TRIAL;
it.skipIf(!path)("compares both production Skills on the frozen briefs, accepting the unchanged script", async()=>{
  mkdirSync(path!);
  const {inputs} = JSON.parse(readFileSync("evaluation/shop-skills/reports/sku-142be12dd6b82654.json","utf8")).current;
  const cases = Object.entries(inputs) as [string,Production & {assets: Asset[]; product:Dossier; seconds:number}][];
  const jobs = cases.flatMap(([key,item])=>(["sales","cinema"] as const).map(skill=>({key,item,skill})));
  const failures:string[]=[];
  async function worker(){
    while(jobs.length){
      const {key,item,skill}=jobs.shift()!;
      const {format,inputs,assets,product,script,seconds}=item;
      const base:Production={id:key,skuId:product.id,accountId:"offline",title:key,revision:1,format,inputs,script,refs:assets.map(a=>a.id),shots:[]};
      const file=key+"-"+skill+".json";
      // Optional, explicitly labelled replay of a prior two-response batch.
      // A changed script invalidates its board and always requires fresh inference.
      const from=process.env.SHOP_RECHECK_TAKES;
      const prior=from ? JSON.parse(readFileSync(from+"/"+file,"utf8")) : undefined;
      if (prior && (prior.sha!==sources[skill][1] || prior.key!==key || prior.calls.length!==2 || !prior.draft))
        throw new Error("复查批次不匹配");
      let reuseBoard=false;
      const calls:{response:string;ms:number;replayed?:boolean}[]=[];
      const request:typeof askOffline=async(...args)=>{
        if(prior && (!calls.length || (reuseBoard && calls.length===1))){
          const response=prior.calls[calls.length].response;
          calls.push({response,ms:0,replayed:true});
          return response;
        }
        const start=Date.now(),response=await askOffline(...args);
        calls.push({response,ms:Date.now()-start}); return response;
      };
      const run={key,skill,sha:sources[skill][1],calls};
      const dest=path+"/"+key+"-"+skill+".json";
      try{
        const config={skill,seconds};
        const written=await directText(base,product,assets,"中文",config,"script",request);
        reuseBoard=!!prior && JSON.stringify(written.script)===JSON.stringify(prior.draft.script);
        const draft=await directText(written,product,assets,"中文",config,"board",request);
        for(const [i,beat] of written.script.entries()) for(const speaker of ["lineA","lineB"] as const)
          expect(draft.shots.filter(s=>s.beat===i).map(s=>shotLines(s,draft.script)[speaker]).join("")).toBe(beat[speaker]);
        expect(draft.shots.reduce((t,s)=>t+s.seconds,0)).toBe(seconds);
        const {issues,remaining}=planStoryRepair(draft,product);
        const blocks=draft.shots.map(s=>shotIssues(draft,s,product)).filter(x=>x.length);
        const summary=directorSummary(draft);
        writeFileSync(dest,JSON.stringify({...run,draft,issues,remaining,blocks,summary}),{flag:"wx"});
        console.log(key,skill,calls.length,issues.length,blocks.length,summary.silent);
      }catch(e){
        failures.push(dest);
        writeFileSync(dest,JSON.stringify({...run,error:String(e)}),{flag:"wx"});
        console.log(key,skill,String(e));
      }
    }
  }
  await Promise.all([worker(),worker()]);
  expect(failures).toEqual([]);
},1200000);
