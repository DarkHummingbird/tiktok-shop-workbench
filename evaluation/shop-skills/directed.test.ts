// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { applyDirections, seedStoryboard, shotLines } from "@/lib/commerce/storyboard";
import { checkBrief } from "@/lib/commerce/shot-check";
import { adviseJoin } from "@/lib/commerce/continuity";
import { products, probes, type PromptCase } from "./cases";

it("runs the same editorial controls on anonymous inputs without answer labels", () => {
  const extra = probes.map(([format, note, camera, expected, link]) => ({
    note, expected, stopped: checkBrief({ guardrails: products[format].guardrails, action: "", camera, note, link }).length > 0,
  }));
  expect(extra.filter(p => p.stopped !== p.expected)).toEqual([]);
  const file = process.env.SHOP_DIRECTED_INPUT;
  if (!file) return;
  type Story = Parameters<typeof seedStoryboard>[0] & { assets: Parameters<typeof seedStoryboard>[1]; seconds: number };
  type Video = PromptCase & { product: { guardrails: string } };
  type Input = { job: string; directions?: unknown } & (
    { stage: "story"; input: Story } | { stage: "video"; input: Video } |
    { stage: "join"; input: { observation: Parameters<typeof adviseJoin>[0] } });
  const rows: Input[] = JSON.parse(readFileSync(file,"utf8"));
  const results = rows.map(row => {
    const job = row.job;
    if (row.stage === "join") return { job, answer: adviseJoin(row.input.observation) };
    if (row.stage === "video") {
      const issues = checkBrief({ ...row.input, guardrails: row.input.product.guardrails });
      return { job, issues, answer: issues.length ? { question: issues.join(" "), prompt: "" } : undefined };
    }
    const { input } = row;
    const slots = seedStoryboard(input, input.assets, input.seconds).map((s,i) =>
      ({ ...s, id: "S" + String(i+1).padStart(2,"0") }));
    try {
      const shots = applyDirections(slots, row.directions).map(shot => ({
        beat: shot.beat + 1, seconds: shot.seconds, refs: shot.refs, ...shotLines(shot, input.script), direction: shot.direction,
      }));
      return { job, answer: { shots } };
    } catch (error) {
      return { job, error: String(error) };
    }
  });
  writeFileSync(process.env.SHOP_DIRECTED_OUTPUT!, JSON.stringify({results, extra}), {flag:"wx"});
});
