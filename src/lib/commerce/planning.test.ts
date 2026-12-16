import { expect, it } from "vitest";
import { creativeDrafts, plannerSelection, referenceBeats } from "./planning";
import { campaignSuggestions, parseMetricsCsv, type LinkedMetric } from "./operations";
import type { Asset, Account, Dossier } from "./compiler";

const account: Account = { id: "general", name: "日用", category: "general", market: "US", language: "English", voice: "Warm", cap: 0 };
const dossier: Dossier = {
  id: "sku", sku: "BOX", name: "收纳盒", category: "general", audience: "",
  facts: "12 × 8 cm", evidence: "", claims: "Claims without evidence", guardrails: "",
};
const assets: Asset[] = [
  { id: "product", skuId: "sku", role: "product", tag: "front", name: "正面", extension: "png", mime: "image/png" },
  { id: "usage", skuId: "sku", role: "scene", tag: "use", name: "使用", extension: "png", mime: "image/png" },
  { id: "scene", skuId: null, role: "scene", tag: "location", name: "场景", extension: "png", mime: "image/png" },
  { id: "reference", skuId: null, role: "pacing", name: "竞品参考", extension: "mp4", mime: "video/mp4", duration: 8 },
];

it("rejects duplicate job rows instead of overwriting one within an import", () => {
  const header = "jobId,views,clicks,orders,gmvUsd,completionPercent";
  expect(() => parseMetricsCsv([header, "job1,80,5,1,10,25", "job1,90,7,1,10,26"].join("\n"))).toThrow("同一成片只能出现一次");
});

it("selects a sole product image after upload but respects clearing and explicit approved versions", () => {
  const other = { ...assets[0], id: "other", skuId: "other-sku" };
  const main = { ...assets[0], id: "main", imageKind: "main" as const };
  const library = [...assets, other, main];
  expect(plannerSelection([...assets, other], "sku").refs).toEqual(["product"]);
  expect(plannerSelection(assets, "sku", []).refs).toEqual([]);
  expect(plannerSelection(library, "sku").refs).toEqual([]);
  const { chosen } = plannerSelection(library, "sku", ["main", "scene", "other", "missing"]);
  const drafts = creativeDrafts({ account, dossier, assets: chosen, angle: "", comments: "", cuts: [] });
  expect(drafts).toHaveLength(3);
  for (const draft of drafts) expect(draft.refs.sort()).toEqual(["main", "scene"]);
});

it("creates independent structures with sourced product evidence and bound shot recommendations", () => {
  const drafts = creativeDrafts({ account, dossier, assets, angle: "", comments: "安装困难\n包装结实", cuts: [2, 6] });
  expect(drafts.map(draft => [draft.format, draft.shots.length])).toEqual([["ugc",3],["drama",4],["remake",3]]);
  expect(drafts[0].shots[1].assetId).toBe("usage");
  expect(drafts[1].shots[0].assetId).toBe("scene");
  expect(drafts[2].creative?.cuts).toEqual(["0.00–2.00 秒","2.00–6.00 秒","6.00–8.00 秒"]);
  expect(drafts[0].creative?.quotes).toEqual(["安装困难"]);
  expect(drafts[0].creative?.sourcedClaim).toBe("");
  expect(drafts[0].refs).not.toContain("reference");
  expect(referenceBeats([3, 1, 3, -2, 7], 5).map(beat => beat.length)).toEqual([1,2,2]);
});

it("preserves old CSVs, records optional financial fields and estimates a sample-gated plan", () => {
  const metrics = parseMetricsCsv("jobId,views,clicks,orders,gmvUsd,completionPercent,profitUsd\nJ1,100,10,5,30,50,-2");
  expect(metrics[0].profitUsd).toBe(-2);
  const row: LinkedMetric = { ...metrics[0], accountId: "general", sku: "BOX", title: "Sample", format: "ugc", hook: "Hook" };
  expect(campaignSuggestions([row], 60)).toEqual([]);
  const suggestions = campaignSuggestions([row, { ...row, jobId: "J2" }, { ...row, jobId: "J3", format: "drama", orders: 2 },
    { ...row, jobId: "J4", format: "drama", orders: 2 }], 60);
  expect(suggestions.reduce((sum, item) => sum + item.budget, 0)).toBeCloseTo(60);
  expect(suggestions[0].sample?.hook).toBe("Hook");
});
