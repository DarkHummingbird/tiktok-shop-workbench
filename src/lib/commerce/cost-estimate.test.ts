import { expect, it } from "vitest";
import { summarizeGenerationCosts, costAmount, costSources, imageEstimate, textEstimate, videoEstimate } from "./cost-estimate";

it("uses input and output token rates, quotes USD in CNY and labels unknown models", () => {
  const text = "商品实拍展示：桌面收纳盒。".repeat(40);
  const usd = textEstimate("openai", "gpt-6.1-terra", text)!;
  const local = textEstimate("openai", "custom", text, undefined, { currency: "CNY", input: 1, output: 5 })!;
  expect(usd.upper).toBeCloseTo(local.upper * costSources.usdCny);
  expect(textEstimate("openai", "custom", text)).toBeUndefined();
  expect(costAmount(textEstimate("claude", "claude-haiku-5-5", text))).not.toContain("¥0.00–");
  expect(textEstimate("deepseek", "deepseek-v4-flash", text)!.upper).toBeGreaterThan(textEstimate("deepseek", "deepseek-v4-flash", text)!.lower);
});

it("counts image references and quotes each video model by duration and resolution", () => {
  const qwen = { provider: "qwen", model: "qwen-image-3.0", mode: "fixture" } as const;
  const seedream = { provider: "doubao", model: "doubao-seedream-5-0-pro-260628", mode: "fixture" } as const;
  expect(imageEstimate(qwen, 2, 1, 1024, 1024).upper).toBeCloseTo(.40);
  expect(imageEstimate(qwen, 2, 2, 1024, 1024).upper).toBeCloseTo(.44);
  expect(imageEstimate(seedream, 1, 1, 1024, 1024).lower).toBeCloseTo(.30);
  expect(imageEstimate(seedream, 1, 2, 1024, 1024).lower).toBeCloseTo(.32);
  expect(imageEstimate({ ...qwen, model: "qwen-image-3.0-pro" }, 1, 1, 1080, 1920).upper).toBeCloseTo(.52);
  expect(imageEstimate(qwen, 1, 1, 1080, 1920).upper).toBeCloseTo(.20);
  expect(imageEstimate(seedream, 1, 1, 2160, 3840).upper).toBeCloseTo(.60);
  const wan = { ...qwen, model: "wan3.0-video" };
  expect(videoEstimate(wan, { seconds: 1, resolution: "720p" }).upper).toBeCloseTo(1.2);
  expect(videoEstimate(wan, { seconds: 5, resolution: "1080p" }).upper).toBeCloseTo(6);
  const prime = videoEstimate({ ...qwen, model: "wan3.0-video-prime" }, { seconds: 5, resolution: "1080p" });
  expect(prime.lower).toBeCloseTo(6);
  expect(prime.upper).toBeCloseTo(9);
  expect(videoEstimate({ ...qwen, model: "happywan" }, { seconds: 5, resolution: "480p" }).upper).toBeCloseTo(1.5);
  expect(videoEstimate({ ...qwen, model: "happywan-prime" }, { seconds: 5, resolution: "720p" }).upper).toBeCloseTo(4.5);
  const seedance = { ...seedream, model: "doubao-seedance-2-5-260628" };
  const seedance720 = videoEstimate(seedance, { seconds: 5, resolution: "720p" });
  expect(seedance720.lower).toBeLessThan(7.56);
  expect(seedance720.upper).toBeGreaterThan(7.56);
  expect(videoEstimate(seedance, { seconds: 5, resolution: "1080p" }).upper).toBeCloseTo(18.711 * 1.1);
  expect(videoEstimate(seedance, { seconds: 5, resolution: "4K" }).upper).toBeCloseTo(30.132 * 1.1);
  const magi = videoEstimate({ provider: "sand", model: "magi-2", mode: "fixture" }, { seconds: 5, resolution: "1080p" });
  expect(magi.upper).toBeCloseTo(.08 * 5 * costSources.usdCny);
  expect(magi.usd).toBe(true);
  expect(() => videoEstimate({ provider: "sand", model: "magi-2", mode: "fixture" }, { seconds: 5, resolution: "720p" })).toThrow("不支持");
});

it("never quotes simulated frames as spend or includes simulated video in a live frame total", () => {
  const frame = { provider: "qwen", model: "qwen-image-3.0", mode: "live" } as const;
  const video = { provider: "qwen", model: "wan3.0-video", mode: "fixture" } as const;
  const shot = { choice: video, estimate: videoEstimate(video, { seconds: 5, resolution: "720p" }) };
  const image = { choice: frame, estimate: imageEstimate(frame, 1, 1, 1080, 1920) };
  expect(summarizeGenerationCosts([shot])?.simulation).toBe(true);
  expect(summarizeGenerationCosts([shot, image])).toMatchObject({ simulation: false, estimate: { upper: image.estimate.upper } });
  expect(summarizeGenerationCosts([{ ...shot, choice: { ...video, mode: "live" } },
    { ...image, choice: { ...frame, mode: "fixture" } }])?.estimate.upper).toBe(3);
  expect(summarizeGenerationCosts([])).toBeUndefined();
});

it("quotes current DeepSeek names and the two official Flash aliases without guessing future prices", () => {
  const quote = (id: string) => textEstimate("deepseek", id, "商品", 1000);
  const flash = quote("deepseek-flash")!;
  expect(flash.lower).toBeCloseTo((22 * 1 + 400 * 4) / 1e6, 8);
  expect(flash.upper).toBeCloseTo((34 * 2 + 1000 * 8) / 1e6, 8);
  expect(quote("deepseek-v4-flash")).toEqual(flash);
  expect(quote("deepseek-v4-flash-vision-exp")).toEqual(flash);
  expect(quote("deepseek-v4-pro")!.upper).toBeCloseTo((34 * 9 + 1000 * 27) / 1e6, 8);
  expect(quote("deepseek-future")).toBeUndefined();
});
