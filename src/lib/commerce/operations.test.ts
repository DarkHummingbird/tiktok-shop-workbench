import { expect, it } from "vitest";
import { analyzeComments, metricOf, parseMetricsCsv, rankFormats } from "./operations";

it("imports numeric records by header, flags invalid rows, and ranks conversion with sample sizes", () => {
  const data = parseMetricsCsv("\uFEFFjobId,views,clicks,orders,gmvUsd,completionPercent\ncut1,100,8,3,19.5,42\ncut2,50,5,1,10,37");
  expect(data.map(row => row.gmvUsd)).toEqual([19.5, 10]);
  expect(() => parseMetricsCsv("jobId,views,clicks,orders,gmvUsd,completionPercent\ncut,9,0,-1,10,37")).toThrow("第 2 行");
  expect(() => metricOf({ ...data[0], completionPercent: 101 })).toThrow("completionPercent");
  expect(rankFormats(data.map(row => ({ ...row, format: "ugc", accountId: "general", sku: "SKU", title: "clip" })))[0])
    .toMatchObject({ samples: 2, totalOrders: 4, format: "ugc" });
});

it("counts unique source comments and keeps quotes as evidence of themes", () => {
  const data = analyzeComments("It was too small\n包装结实\nIt was too small\n安装困难");
  expect(data.count).toBe(3);
  expect(data.topics.find(item => item.name === "尺寸与适配")?.examples).toEqual(["It was too small"]);
});

it("flags missing evidence, exact restrictions and missing per-shot product references", async () => {
  const { reviewFindings } = await import("./review");
  const results = reviewFindings({ claims: "可浸水", evidence: "", guardrails: "禁止防水；避免官方认证",
    lines: ["完全防水"], shots: [{ refs: ["scene"] }, { refs: ["product"] }], productIds: ["product"] });
  expect(results).toHaveLength(3);
  expect(results).toContain("台词命中 SKU 限制词：防水");
});
