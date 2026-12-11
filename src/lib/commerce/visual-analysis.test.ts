// @vitest-environment node
import { expect, it } from "vitest";
import { frameSimilarity, paletteOf } from "./visual-analysis";

it("reports measured dominant pixel buckets rather than semantic color guesses", () => {
  expect(paletteOf(Uint8Array.from([255,0,0, 240,0,0, 0,0,255]))).toEqual([
    { hex: "#f80000", percent: 67 }, { hex: "#0000ff", percent: 33 },
  ]);
});

it("separates identical sampled frames from clearly different pixels", () => {
  const red = Uint8Array.from([255,0,0,255,0,0]);
  const blue = Uint8Array.from([0,0,255,0,0,255]);
  expect(frameSimilarity(red, red)).toBe(100);
  expect(frameSimilarity(red, blue)).toBe(33);
  expect(() => frameSimilarity(red, new Uint8Array())).toThrow();
});
