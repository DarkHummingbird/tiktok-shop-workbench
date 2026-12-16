import { describe, expect, it } from "vitest";
import { applyDirections, type Shot } from "./storyboard";
import { adviseJoin, continuityWarning, startInstruction, tailDepth, type Handoff } from "./continuity";
import { checkBrief } from "./shot-check";

const link: Handoff = { shotId: "before", versionId: "a", mode: "continue", useTail: true,
  state: "瓶盖已经拧下", person: "店员右手握瓶", object: "标签朝外", scene: "窗边平视", result: "early" };
const before: Shot = { id: "before", seconds: 6, beat: 0, assetId: "p", refs: ["p"], direction: "举杯",
  framing: "fit", observations: { a: link }, dialogue: { lineA:"第一句", lineB:"" } };
const after: Shot = { ...before, id: "after", seconds: 7, handoff: link };
const brief = { action: "举杯", note: "", camera: "still", guardrails: "只拍正面，不承诺防漏" } as const;

describe("protected storyboard edits", () => {
  it("matches by shot ID, not return order, and retains editorial choices", () => {
    expect(applyDirections([before, after], { after: "放下", before: "抬手" })).toEqual([
      { ...before, direction: "抬手" }, { ...after, direction: "放下" }]);
    expect(before.direction).toBe("举杯");
  });
  it("rejects incomplete, stale, malformed and overlong edits atomically", () => {
    for (const bad of [{ before: "缺一镜" }, { before: "一", other: "二" }, {before:"一", after:{seconds:99}},
      {before:"一", after:" "}, {before:"一",after:"长".repeat(601)}, {before:"一",after:"二",extra:"三"}])
      expect(() => applyDirections([before, after], bad)).toThrow();
  });
});

it("checks the actual product rules, including frame notes and end state", () => {
  expect(checkBrief({ ...brief, frame:"保证防漏", end:"展示背面" })).toHaveLength(2);
  expect(checkBrief({ ...brief, guardrails:"", frame:"展示背面" })).toEqual([]);
  expect(checkBrief({ ...brief, action:"不要写防漏，改为推近" })).toHaveLength(1);
  expect(checkBrief({ ...brief, action:"把杯子推给朋友", note:"不要拉远" })).toEqual([]);
});
it("refuses a repeated action but allows a missing step or a different prop", () => {
  expect(checkBrief({ ...brief, link, action:"再拧开瓶盖" })[0]).toContain("开盖");
  expect(checkBrief({ ...brief, link, action:"拧开另一瓶" })).toEqual([]);
  expect(checkBrief({ ...brief, link:{...link,result:"missing",state:"尚未打开"}, action:"先拧开瓶盖" })).toEqual([]);
});
it("binds optional state to the chosen version and resets a broken tail chain", () => {
  expect(continuityWarning(before, after, "a")).toBe("");
  for (const k of ["scene","person","object"] as const) {
    expect(startInstruction(link)).toContain(link[k]);
    expect(continuityWarning(before, {...after,handoff:{ ...link,[k]:"不同" }}, "a")).toBeTruthy();
  }
  expect(tailDepth([before,after],1)).toBe(1);
  expect(tailDepth([{...before,id:"other"},after],1)).toBe(0);
});
it("prioritizes version validity, then action repair, then a new composition", () => {
  expect(adviseJoin({rejected:true, missing:true,angle:true}).choice).toBe("ask");
  expect(adviseJoin({early:true,angle:true}).choice).toBe("fix");
  expect(adviseJoin({depth:3}).choice).toBe("reset");
  expect(adviseJoin({depth:2}).choice).toBe("tail");
});
