import { expect, it } from "vitest";
import { fitStudioCaptions } from "./timeline";

it("allows time to read the cast name without shortening longer cues or modifying the input", () => {
  const cue = { text: "办公室职员 · 看商品详情", startSec: 0.12, endSec: 1.27 };
  const [fitted] = fitStudioCaptions([cue], 0, 4);
  expect(fitted.endSec).toBeCloseTo(0.12 + 2 + 1 / 14);
  expect(cue.endSec).toBe(1.27);
  expect(fitStudioCaptions([{ ...cue, endSec: 3 }], 0, 4)[0].endSec).toBe(3);
});

it("keeps automatic captions inside the trim and clear of the next speaker", () => {
  const cues = [
    { text: "第一位已经说完", startSec: 0, endSec: 1 },
    { text: "第二位正在说话", startSec: 1.2, endSec: 1.5 },
  ];
  expect(fitStudioCaptions(cues, 0, 1.8).map(c => c.endSec)).toEqual([1.2, 1.8]);
  expect(fitStudioCaptions(cues, 1, 1).map(c => c.text)).toEqual(["第二位正在说话"]);
  expect(fitStudioCaptions(cues, 0.5, 0.5)).toEqual([{ ...cues[0], startSec: 0, endSec: 0.5 }]);
});
