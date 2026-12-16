// @vitest-environment node
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { frameAdvisory, inspectCut, inspectInputs, timingNotes } from "./preflight";
import { generationPreview, verifyPreview } from "./generation-preview";
import { saveProduction } from "./production-store";
import { seedScript, seedStoryboard } from "./storyboard";
import { assetPath, store } from "./store";
import { defaultStudio, studioShot } from "./studio";
import { renderStudioStep } from "./studio-render";
import { selectTimelineVersion, timelineClipPath, timelineInputSignature } from "./timeline-store";
import type { TimelineVersion } from "./timeline";
import type { Asset, Dossier } from "./compiler";

const root = mkdtempSync(join(tmpdir(), "shop-preflight-"));
const product: Asset = { id: "box", name: "纸盒", role: "product", skuId: "sku", extension: "png", mime: "image/png" };
const clip: Asset = { id: "video", name: "实拍", role: "footage", skuId: "sku", extension: "mp4", mime: "video/mp4" };
const dossier: Dossier = { id: "sku", name: "方形纸盒", category: "general", sku: "SKU", audience: "", facts: "白色",
  claims: "", evidence: "", guardrails: "" };
const inputs = { actorA: "小张", actorB: "小李", setup: "找纸", punchline: "找到了" };
const script = seedScript("skit", inputs, dossier);
const base = { accountId: "test", skuId: "sku", title: "检查", format: "skit" as const, refs: ["box", "video"], inputs, script };

beforeAll(() => {
  vi.stubEnv("APP_DATA_DIR", root);
  store().prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("test", "测试", "general", "US", "English", "direct", 0);
  store().prepare("INSERT INTO dossiers VALUES (@id,@sku,@name,@category,@audience,@facts,@claims,@evidence,@guardrails)").run(dossier);
  for (const asset of [product, clip]) store().prepare("INSERT INTO assets VALUES (@id,@name,@role,@skuId,@extension,@mime)").run(asset);
  store().prepare("INSERT INTO asset_probes (id,duration,audio) VALUES ('video',2,0)").run();
  mkdirSync(dirname(assetPath(clip)), { recursive: true });
  copyFileSync(join(process.cwd(), "public/examples/tissue.png"), assetPath(product));
  execFileSync(ffmpegBin(), ["-v","error","-f","lavfi","-i","color=white:s=192x108:d=1:r=24",
    "-f","lavfi","-i","color=black:s=192x108:d=1:r=24","-filter_complex","[0:v][1:v]concat=n=2:v=1:a=0",assetPath(clip)]);
});

afterAll(() => {
  store().close();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it("warns only about extreme samples and respects the selected cue duration", () => {
  expect(frameAdvisory(Uint8Array.of(255,255,255))).toBe("接近全白");
  expect(frameAdvisory(Uint8Array.of(45,45,45,46,46,46))).toBe("明暗变化很小");
  expect(frameAdvisory(Uint8Array.of(0,0,0,255,255,255))).toBeUndefined();
  const item = { voiceId: "voice", seconds: 4, captions: [{ text: "这是一个过长的字幕", startSec: 0, endSec: 0.5 }] } as TimelineVersion;
  expect(timingNotes(item, 5)).toHaveLength(2);
  expect(timingNotes({ ...item, captions: [] }, 4)).toEqual([]);
});

it("inspects the trimmed footage, excludes the simulated cast, and rejects file changes", async () => {
  const shots = seedStoryboard(base, [product]);
  const first = { ...shots[0], assetId: clip.id, refs: [clip.id], seconds: 1, sourceStart: 1, framing: "crop" as const };
  const draft = { ...base, shots: [first, ...shots.slice(1)], revision: 1, id: "frames" };
  const studio = defaultStudio(draft, []);
  const saved = saveProduction({ ...draft, studio }, 0);
  await renderStudioStep(saved.id, saved.revision, "cast");
  const choice = { provider: "qwen", model: "qwen-image-3.0", mode: "fixture" } as const;
  const preview = () => generationPreview(saved, saved.shots[0], "frame", choice);
  const initial = preview();
  const inspection = await inspectInputs(saved, saved.shots[0], initial);
  expect(inspection.notes.join(" ")).toMatch(/接近全黑.*第 1 秒.*模拟人物/);
  expect(inspection.product).toContain("data:image/jpeg");
  expect(inspection.images).toHaveLength(1);
  expect(initial.prompt).not.toContain("图 2");
  expect(studioShot(saved, saved.shots[0]).frame.cast).toBe(true);
  writeFileSync(assetPath(clip), "unreadable");
  expect(() => verifyPreview(preview(), initial.digest)).toThrow("重新预览");
  await expect(inspectInputs(saved, saved.shots[0], preview())).rejects.toThrow("无法读取");
});

it("compares only continuous shots, keeps cutaways separate and rejects outdated selections", async () => {
  const shots = seedStoryboard(base, [product]);
  const ids = ["shot-a", "shot-b", "shot-c"];
  const note = { state: "物品放在桌上", result: "matched" as const };
  for (const i of [1, 2]) {
    shots[i-1].observations = { [ids[i-1]]: note };
    shots[i].handoff = { ...note, versionId: ids[i-1], shotId: shots[i-1].id, mode: i === 1 ? "continue" : "cut" };
  }
  const draft = saveProduction({ ...base, id: "cut", shots }, 0);
  for (const [i, shot] of draft.shots.entries()) {
    const file = timelineClipPath(draft.id, ids[i]);
    mkdirSync(dirname(file), { recursive: true });
    execFileSync(ffmpegBin(), ["-v", "error", "-f", "lavfi", "-i", "color=" + (i === 1 ? "white" : "black") + ":s=96x160:d=1", file]);
    store().prepare("INSERT INTO timeline_versions VALUES (?,?,?,?)").run(ids[i], draft.id, shot.id, JSON.stringify({
      id: ids[i], shotId: shot.id, title: "色板", source: "image", seconds: 1, captions: [],
      inputSignature: timelineInputSignature(draft, shot, "image"),
    }));
    selectTimelineVersion(draft, shot.id, ids[i]);
  }
  const report = await inspectCut(draft.id, draft.revision, ids);
  expect(report[1].difference).toBeGreaterThan(95);
  expect(report[1].notes.join(" ")).toContain("续拍前后");
  expect(report[2].difference).toBeUndefined();
  await expect(inspectCut(draft.id, draft.revision, ids.slice().reverse())).rejects.toThrow("选版已变化");
  writeFileSync(timelineClipPath(draft.id, ids[0]), "broken");
  const broken = await inspectCut(draft.id, draft.revision, ids);
  expect(broken[0].readable).toBe(false);
  expect(broken[1].difference).toBeUndefined();
});
