// @vitest-environment node
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Asset, Dossier, Format } from "./compiler";
import { playbooks, seedScript, seedStoryboard, timelineSrt } from "./storyboard";
import { store, readJob } from "./store";
import { productionPreviews, queueProduction, saveProduction, shotPath } from "./production-store";

const path = mkdtempSync(join(tmpdir(), "shop-production-"));
const dossier: Dossier = {
  id: "case", sku: "BOX", name: "收纳盒", category: "general", audience: "", facts: "12 × 8 cm",
  claims: "收纳小物", evidence: "包装标签", guardrails: "",
};
const assets: Asset[] = [
  { id: "product", name: "商品", role: "product", skuId: "case", extension: "png", mime: "image/png" },
  { id: "cast-a", name: "甲", role: "presenter", skuId: null, extension: "png", mime: "image/png" },
  { id: "cast-b", name: "乙", role: "presenter", skuId: null, extension: "png", mime: "image/png" },
  { id: "scene", name: "场景", role: "scene", skuId: null, extension: "png", mime: "image/png" },
  { id: "pacing", name: "参考节奏", role: "pacing", skuId: null, extension: "mp4", mime: "video/mp4" },
];

beforeAll(() => {
  vi.stubEnv("APP_DATA_DIR", path);
  store().prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("general", "测试账号", "general", "US", "English", "Direct and practical", 0);
  store().prepare("INSERT INTO dossiers VALUES (@id,@sku,@name,@category,@audience,@facts,@claims,@evidence,@guardrails)").run(dossier);
  for (const asset of assets) store().prepare("INSERT INTO assets VALUES (@id,@name,@role,@skuId,@extension,@mime)").run(asset);
});

afterAll(() => {
  store().close();
  vi.unstubAllEnvs();
  rmSync(path, { recursive: true, force: true });
});

it.each(Object.keys(playbooks) as Format[])("builds and saves the %s workflow with its own beats and assets", format => {
  const inputs = Object.fromEntries(playbooks[format].fields.map(([key]) => [key, key]));
  const script = seedScript(format, inputs, dossier);
  const refs = assets.filter(asset => format === "remake" || asset.role !== "pacing");
  const draft = { id: format, title: format, accountId: "general", skuId: "case", format, inputs, script,
    refs: refs.map(asset => asset.id), shots: seedStoryboard({ format, inputs, script }, refs) };
  const saved = saveProduction(draft, 0);
  expect(saved.shots).toHaveLength(playbooks[format].stages.length);
  expect(saved.shots.map(shot => shot.beat)).toEqual(playbooks[format].stages.map((_, i) => i));
  expect(saved.shots.every(shot => shot.refs.includes(shot.assetId))).toBe(true);
  if (format === "remake") {
    expect(saved.script[0].action).toContain("opening");
    expect(saved.shots.every(shot => !shot.refs.includes("pacing"))).toBe(true);
  }
  if (format === "drama") expect(saved.shots[0].assetId).toBe("scene");
  if (format === "skit") expect(saved.shots[1].assetId).toBe("cast-b");
});

it("invalidates only edited previews, uses optimistic saves and snapshots the reviewed cut", () => {
  const format = "skit";
  const inputs = { actorA: "A", actorB: "B", setup: "Setup", punchline: "Original" };
  const script = seedScript(format, inputs, dossier);
  let draft = saveProduction({ id: "edit", title: "cut", accountId: "general", skuId: "case", format, script, inputs,
    refs: ["product", "cast-a"], shots: seedStoryboard({ format, script, inputs }, assets.slice(0, 2)) }, 0);
  const fakePreview = (id: string) => {
    const file = shotPath(draft, draft.shots.find(shot => shot.id === id)!);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "test placeholder");
  };
  draft.shots.forEach(shot => fakePreview(shot.id));
  const old = draft.revision;
  const first = draft.shots[0].id;
  draft.shots[0] = { ...draft.shots[0], seconds: 5, dialogue: { lineA: "Changed", lineB: "Reply" } };
  draft = saveProduction(draft, old);
  expect(() => saveProduction(draft, old)).toThrow("其他窗口");
  expect(productionPreviews(draft)).toEqual(draft.shots.slice(1).map(shot => shot.id));
  expect(() => queueProduction(draft.id, old)).toThrow("草稿有更新");
  expect(() => queueProduction(draft.id, draft.revision)).toThrow("预览全部");
  fakePreview(first);
  const id = queueProduction(draft.id, draft.revision);
  expect(queueProduction(draft.id, draft.revision)).toBe(id);
  const snapshot = readJob(id).snapshot.production!;
  expect(timelineSrt(format, inputs, snapshot.script, snapshot.shots)).toContain("00:00:02,500 --> 00:00:05,000\nB · B: Reply");
  expect(readJob(id)).toMatchObject({ mode: "mock", quoted: 0, actual: 0, status: "queued" });
});

it("freezes the selected studio cut and invalidates downstream previews when a stage is redone", async () => {
  const { defaultStudio, studioShot, voiceCues } = await import("./studio");
  const { studioStage, studioPath, studioProgress } = await import("./studio-store");
  const { mockVoiceWav } = await import("./studio-render");
  const { readProduction } = await import("./production-store");
  const base = readProduction("skit");
  const draft = saveProduction({ ...base, id: "studio", studio: defaultStudio(base, ["cast-a", "cast-b"]) }, 0);
  const emit = (step: Parameters<typeof studioStage>[1], shot?: typeof draft.shots[number]) => {
    const token = crypto.randomUUID();
    const stage = studioStage(draft, step, shot);
    const file = studioPath(draft.id, step, token);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "media placeholder");
    store().prepare(`INSERT INTO studio_outputs (draftId,scope,step,signature,token) VALUES (?,?,?,?,?)
      ON CONFLICT(draftId,scope,step,signature) DO UPDATE SET token=excluded.token`)
      .run(draft.id, stage.scope, step, stage.signature, token);
    return token;
  };
  expect(() => queueProduction(draft.id, draft.revision, true)).toThrow("定妆");
  emit("cast");
  for (const shot of draft.shots) {
    for (const step of ["frame", "motion", "voice", "sync"] as const) emit(step, shot);
  }
  const id = queueProduction(draft.id, draft.revision, true);
  const cut = readJob(id).snapshot.studioCut!;
  expect(cut.clips).toHaveLength(3);
  expect(cut.captions).toContain("punchline");
  const shot = draft.shots[0];
  const previousMotion = studioProgress(draft).shots[shot.id].motion;
  const previousLip = cut.clips[0].token;
  emit("voice", shot);
  expect(studioProgress(draft).shots[shot.id]).toMatchObject({ motion: previousMotion, sync: undefined });
  expect(() => queueProduction(draft.id, draft.revision, true)).toThrow("口型");
  emit("sync", shot);
  expect(queueProduction(draft.id, draft.revision, true)).not.toBe(id);
  expect(readJob(id).snapshot.studioCut!.clips[0].token).toBe(previousLip);

  const spec = studioShot(draft, shot);
  const cues = voiceCues({ ...spec.voice, lineA: "Hello there", lineB: "Reply" }, shot.seconds);
  expect(cues[0].end).toBeLessThan(cues[1].start);
  const wav = mockVoiceWav(spec.voice, shot.seconds);
  expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
  expect(wav.readUInt32LE(40)).toBe(shot.seconds * 24000 * 2);
  expect(wav.subarray(44).some(byte => byte !== 0)).toBe(true);
});

it("surfaces an unfinished media task with a direct link to its shot", async () => {
  const { readProduction } = await import("./production-store");
  const { recentProjectProgress } = await import("./project-progress");
  const draft = readProduction("ugc");
  const shotId = draft.shots[0].id;
  store().prepare("INSERT INTO media_video_tasks VALUES (?,?,?,?)").run("pending-video", draft.id, shotId, JSON.stringify({
    id: "pending-video", shotId, revision: draft.revision, status: "unknown",
  }));
  expect(recentProjectProgress().find(item => item.id === draft.id)).toMatchObject({
    stage: "studio", shotId, action: "核对原任务", label: "视频提交结果未知，请先核对",
  });
  store().prepare("UPDATE media_video_tasks SET payload=? WHERE id=?").run(JSON.stringify({
    id: "pending-video", shotId, revision: draft.revision, status: "ready",
  }), "pending-video");
  expect(recentProjectProgress().find(item => item.id === draft.id)?.action).not.toBe("核对原任务");
});

it("keeps version choices per shot, rolls back through the selection history, and freezes a mixed cut", async () => {
  const { readProduction } = await import("./production-store");
  const { confirmTimelineVersion, timelineClipPath, selectTimelineVersion, timelineState, timelineInputSignature } = await import("./timeline-store");
  const base = readProduction("skit");
  const draft = saveProduction({ ...base, id: "mixed-cut" }, 0);
  const [first, second, third] = draft.shots;
  const add = (id: string, shotId: string, source: "image" | "external" | "footage" | "studio", seconds: number, legacy = false) => {
    const file = timelineClipPath(draft.id, id);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "media placeholder");
    store().prepare("INSERT INTO timeline_versions VALUES (?,?,?,?)")
      .run(id, draft.id, shotId, JSON.stringify({
        id, shotId, source, seconds, title: id, ...(!legacy && { inputSignature: timelineInputSignature(draft, draft.shots.find(shot => shot.id === shotId)!, source) }), captions: [{ startSec: 0, endSec: seconds, text: id }],
      }));
    return id;
  };
  const footage = add("camera", first.id, "footage", 3);
  const exterior = add("imported", second.id, "external", 2);
  const mock = add("simulation", third.id, "studio", 5);
  const alternate = add("alternate", first.id, "image", 4);
  const thirdChoice = add("alternate-2", first.id, "external", 6);
  expect(() => queueProduction(draft.id, draft.revision, "timeline")).toThrow("镜头 1");
  expect(() => selectTimelineVersion(draft, first.id, exterior)).toThrow("不属于此镜头");
  selectTimelineVersion(draft, first.id, footage);
  selectTimelineVersion(draft, second.id, exterior);
  selectTimelineVersion(draft, third.id, mock);
  const initial = queueProduction(draft.id, draft.revision, "timeline");
  expect(queueProduction(draft.id, draft.revision, "timeline")).toBe(initial);
  selectTimelineVersion(draft, first.id, alternate);
  selectTimelineVersion(draft, first.id, thirdChoice);
  const later = queueProduction(draft.id, draft.revision, "timeline");
  expect(later).not.toBe(initial);
  selectTimelineVersion(draft, first.id);
  expect(timelineState(draft)[first.id].selected).toBe(alternate);
  selectTimelineVersion(draft, first.id);
  expect(timelineState(draft)[first.id]).toMatchObject({ selected: footage, canRollback: false });
  expect(timelineState(draft)[second.id].selected).toBe(exterior);
  expect(queueProduction(draft.id, draft.revision, "timeline")).toBe(initial);
  expect(readJob(later).snapshot.timelineCut?.clips.map(clip => clip.id)).toEqual([thirdChoice, exterior, mock]);
  expect(readJob(initial).snapshot.duration).toBe(10);
  expect(readJob(initial).snapshot.timelineCut?.captions.map(cue => [cue.startSec, cue.endSec])).toEqual([[0,3],[3,5],[5,10]]);

  const revised = saveProduction({ ...draft, script: draft.script.map((beat, i) =>
    i === first.beat ? { ...beat, lineA: "这是新的台词" } : beat) }, draft.revision);
  expect(timelineState(revised)[first.id].needsReview).toBe(true);
  expect(timelineState(revised)[second.id].needsReview).toBe(false);
  expect(() => queueProduction(revised.id, revised.revision, "timeline")).toThrow("镜头 1");
  confirmTimelineVersion(revised, first.id, footage);
  const retained = queueProduction(revised.id, revised.revision, "timeline");
  expect(readJob(retained).snapshot.timelineCut?.retainedVersionIds).toEqual([footage]);
  const legacy = add("legacy-camera", first.id, "footage", 3, true);
  selectTimelineVersion(revised, first.id, legacy);
  expect(timelineState(revised)[first.id].needsReview).toBe(true);
  expect(() => confirmTimelineVersion(revised, first.id, footage)).toThrow("请先选用");
  confirmTimelineVersion(revised, first.id, legacy);
  const changed = saveProduction({ ...revised, shots: revised.shots.map(shot =>
    shot.id === first.id ? { ...shot, direction: "新画面" } : shot) }, revised.revision);
  expect(timelineState(changed)[first.id].needsReview).toBe(true);

});
