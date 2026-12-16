// @vitest-environment node
import Database from "better-sqlite3";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { cropFields, clipStart, clipFraming } from "./clip-adjustments";
import { readLegacyScripts } from "./legacy-scripts";
import { planNarration } from "./narration";
import { cuesToSrt, cuesToVtt } from "./timeline";
import { snapshotVtt } from "./production-render";
import { timelineInputSignature } from "./timeline-store";
import type { Production, Shot } from "./storyboard";

it("only reads a selected legacy script and does not initiate a database or run recovery", () => {
  const dir = mkdtempSync(join(tmpdir(), "shop-script-import-"));
  const file = join(dir, "sqlite.db");
  vi.stubEnv("APP_DATA_DIR", dir);
  try {
    expect(readLegacyScripts(null)).toEqual([]);
    expect(existsSync(file)).toBe(false);
    const db = new Database(file);
    db.exec(`CREATE TABLE projects(id TEXT, name TEXT);
      CREATE TABLE scripts(id TEXT, project_id TEXT, title TEXT, version INT, selected INT, shots TEXT, created_at INT);
      INSERT INTO projects VALUES('p','旧项目');
      INSERT INTO scripts VALUES('one','p','选用',2,1,'[{"voiceover":"一。"},{"description":"不导入"},{"voiceover":"二。"}]',10);
      INSERT INTO scripts VALUES('two','p','初稿',1,0,'[{"voiceover":"旧稿"}]',9);`);
    db.close();
    const before = readFileSync(file);
    expect(readLegacyScripts(null)).toEqual([
      { id: "one", project: "旧项目", title: "选用", version: 2, selected: 1 },
      { id: "two", project: "旧项目", title: "初稿", version: 1, selected: 0 },
    ]);
    expect(readLegacyScripts("one")).toEqual({ text: "一。\n二。", skipped: 1 });
    expect(() => readLegacyScripts("missing")).toThrow("无法读取");
    expect(readFileSync(file)).toEqual(before);
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("retains punctuation, extra lines and unfilled beats for review", () => {
  expect(planNarration("容量 1.5 L。Take a look! Done.", 3).map(p => p.line)).toEqual(["容量 1.5 L。", "Take a look!", "Done."]);
  expect(planNarration("一\n二", 4).map(p => p.line)).toEqual(["一", "二", "", ""]);
  const many = Array.from({ length: 55 }, (_, i) => String(i));
  expect(planNarration(many.join("\n"), 3).map(p => p.line).join(" ")).toEqual(many.join(" "));
});

it("clips playback to a valid start even near the end of a short source", () => {
  expect(clipStart(10.01, 10.519, 4)).toBe(6.51);
  expect(clipStart(0, 3, 4)).toBeUndefined();
  expect(clipStart(1.234, 10, 3)).toBe(1.23);
});

it("rejects invalid crops and preserves signatures for centered or uncropped versions", () => {
  const shot = { framing: "crop", beat: 0, direction: "开箱" } as Shot;
  const draft = { script: [{ lineA: "你好", lineB: "" }] } as Production;
  const sig = (crop?: Shot["crop"]) => timelineInputSignature(draft, { ...shot, ...cropFields("crop", crop) }, "footage");
  expect(sig()).toBe(sig({ x: .5, y: .5 }));
  expect(sig()).not.toBe(sig({ x: .1, y: .5 }));
  expect(cropFields("fit", { x: 0, y: 1 })).toEqual({});
  expect(clipFraming("crop", { x: 0, y: 1 })).toEqual({ mode: "crop", positionX: 0, positionY: 1 });
  for (const x of [-1, 1.05, "0", NaN]) expect(() => cropFields("crop", { x, y: .5 })).toThrow("裁切位置");
});

it("uses frozen subtitle cues for VTT and SRT including subtitle-like text", () => {
  const cue = { text: "原文 00:00:00,123", startSec: .125, endSec: 2.003 };
  const srt = "1\n00:00:00,125 --> 00:00:02,003\n原文 00:00:00,123\n";
  const vtt = "WEBVTT\n\n1\n00:00:00.125 --> 00:00:02.003\n原文 00:00:00,123\n";
  expect(cuesToSrt([cue])).toEqual(srt);
  expect(cuesToVtt([cue])).toEqual(vtt);
  for (const snapshot of [{ timelineCut: { captions: [cue] } }, { studioCut: { captions: srt } }]) {
    expect(snapshotVtt(snapshot as Parameters<typeof snapshotVtt>[0])).toEqual(vtt);
  }
});
