// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { applyTextEdits, auditStory, planStoryRepair } from "@/lib/commerce/story-audit";
import { shotIssues } from "@/lib/commerce/shot-check";
import { shotPrompts } from "@/lib/commerce/shot-prompts";
import { defaultStudio, studioShot } from "@/lib/commerce/studio";
import type { Dossier, Asset } from "@/lib/commerce/compiler";
import type { Production } from "@/lib/commerce/storyboard";

type Entry = {
  job: string;
  source: Pick<Production, "inputs" | "format" | "script"> & { product: Dossier; assets: Asset[] };
  shots: { beat:number; direction:string; seconds:number; refs:string[]; lineA:string; lineB:string }[];
};

it.skipIf(!process.env.SHOP_FLOW_IN)("checks repair, reversal and production prompts for accepted boards", () => {
  const items: Entry[] = JSON.parse(readFileSync(process.env.SHOP_FLOW_IN!, "utf8"));
  const results = items.map(({ job, source, shots }) => {
    const { product, assets, format, inputs, script } = source;
    const draft: Production = { id:job, skuId:product.id, accountId:"lab", revision:1, title:"独立复测",
      format, inputs, script, refs:assets.map(a=>a.id),
      shots:shots.map((s,i)=>({ id:"s"+i, beat:s.beat-1, direction:s.direction, seconds:s.seconds,
        refs:s.refs, assetId:s.refs[0], framing:"fit", dialogue:{lineA:s.lineA,lineB:s.lineB} })) };
    draft.studio = defaultStudio(draft, assets.filter(a=>a.role==="presenter").map(a=>a.id));
    const check = (d:Production) => d.shots.flatMap((s,i) => {
      const errors = shotIssues(d,s,product);
      return errors.length ? [{ shot:i+1, errors }] : [];
    });
    const plan = planStoryRepair(draft,product);
    const proposed = applyTextEdits(draft,plan.edits);
    expect(auditStory(proposed,product)).toEqual(plan.remaining);
    expect(applyTextEdits(proposed,plan.edits,true)).toEqual(draft);
    const locked = (d:Production) => d.shots.map(s=>({...s,direction:""}));
    expect(locked(proposed)).toEqual(locked(draft));
    const blocked = check(proposed);
    const prompts = proposed.shots.map((s,i) => {
      if (blocked.some(b=>b.shot===i+1)) return null;
      const {image,video} = shotPrompts(proposed,s,product,assets);
      for (const text of [image,video]) {
        for (const field of [product.facts,product.guardrails,s.direction]) expect(text).toContain(field);
      }
      return {image,video};
    });
    return { job, draft, camera:proposed.shots.map(s=>studioShot(proposed,s).motion.move), ...plan, before:check(draft), blocked, prompts };
  });
  writeFileSync(process.env.SHOP_FLOW_OUT!,JSON.stringify(results),{flag:"wx"});
});
