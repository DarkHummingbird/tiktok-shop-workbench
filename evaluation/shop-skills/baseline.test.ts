// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { seedScript, seedStoryboard, shotLines } from "@/lib/commerce/storyboard";
import type { Asset, Format } from "@/lib/commerce/compiler";
import { sequencePlan, continuityGuide } from "@/lib/commerce/sequence-plan";
import { products } from "./cases";
import { evaluate } from "./compare";

const briefs: Record<Format, Record<string, string>> = {
  ugc: { presenter: "厨房店员", problem: "桌面拥挤", demo: "食指按正面按钮一次", cta: "查看商品页" },
  remake: { opening: "先近后远", middle: "两处快切", ending: "正面定格", rewrite: "只展示自有针织衫正面和袖口" },
  drama: { lead: "主人准备冰咖啡", opponent: "客人提前按门铃", setting: "厨房",
    resolution: "主人拧开瓶盖放在杯右侧，再把冷萃倒入冰杯" },
  skit: { actorA: "阿乐", actorB: "小乔", setup: "谁拿了我的杯子？", punchline: "你右手上那只是谁的？" },
};

it("replays four Shop formats across 30, 60 and 90 seconds with stable IDs and intact dialogue", () => {
  // Historical comparisons must replay the exact original scripts, even when the live templates change.
  const frozen = process.env.SHOP_FROZEN_BOARDS
    ? JSON.parse(readFileSync(process.env.SHOP_FROZEN_BOARDS, "utf8")) : undefined;
  const boards = (Object.keys(briefs) as Format[]).flatMap(format => [30, 60, 90].map(seconds => {
    const product = { ...products[format], sku: format, id: format, audience: "", claims: "", evidence: "" };
    const inputs = briefs[format];
    const script: ReturnType<typeof seedScript> = frozen
      ? frozen[format + seconds].map(({ action, lineA, lineB }: ReturnType<typeof seedScript>[number]) => ({ action, lineA, lineB }))
      : seedScript(format, inputs, product);
    const assets: Asset[] = (["product", "scene", "presenter", "presenter"] as const).map((role, i) =>
      ({ role, id: role+i, skuId: format, extension: "png", mime: "image/png", name: role+i }));
    const planned = seedStoryboard({ format, script, inputs }, assets, seconds);
    const shots = planned.map(shot => ({
      beat: shot.beat + 1, seconds: shot.seconds, direction: shot.direction,
      refs: shot.refs, ...shotLines(shot, script),
    }));
    expect(shots.reduce((total, s) => total + s.seconds, 0)).toEqual(seconds);
    expect(shots.every(s => s.seconds >= 1 && s.seconds <= 15 && s.refs.includes("product0"))).toBe(true);
    for (const k of ["lineA", "lineB"] as const)
      expect(shots.map(s => s[k]).filter(Boolean)).toEqual(script.map(s => s[k]).filter(Boolean));
    return { ...(process.env.SHOP_SEQUENCE === "1" && { plan: { guide:continuityGuide, shots:sequencePlan({format,shots:planned}) } }), id: format + seconds, input: { format, inputs, product, seconds, script, assets }, shots };
  }));
  expect(boards).toHaveLength(12);
  if (process.env.SHOP_LAB_OUTPUT)
    writeFileSync(process.env.SHOP_LAB_OUTPUT, JSON.stringify({ boards, previous: evaluate() }), { flag: "wx" });
});
