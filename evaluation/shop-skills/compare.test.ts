// @vitest-environment node
import { expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { evaluate, policies } from "./compare";

it("replays the same fixed cases for each candidate, without touching merchant data", () => {
  const result = evaluate();
  expect(evaluate()).toEqual(result);
  expect(new Set(result.shots.map(s => s.input.id)).size).toBe(result.shots.length);
  expect(result.shots.filter(s => s.conflict)).toHaveLength(4);
  expect(result.shots.filter(s => s.input.link)).not.toHaveLength(0);
  for (const shot of result.shots) {
    for (const run of shot.results) {
      expect(run.text.length).toBeGreaterThan(0);
      expect(run.text).not.toContain("台词不进视频正文");
    }
    const current = shot.results[1];
    expect(current.checks.商品事实及限制).toBe(true);
    expect(current.checks.主动作).toBe(true);
    if (shot.input.link) expect(current.checks.实际接镜).toBe(true);
  }
  if (process.env.SHOP_SKILL_REPORT) {
    writeFileSync(process.env.SHOP_SKILL_REPORT, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  }
});

it("stops on invalid sources before trying any continuation strategy", () => {
  for (const policy of policies) {
    for (const reason of ["rejected", "stale", "unreadable"]) {
      expect(policy.run({ [reason]: true, angle: true, missing: true })).toBe("ask");
    }
  }
});
