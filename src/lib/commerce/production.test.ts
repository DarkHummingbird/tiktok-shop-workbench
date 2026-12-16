// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Asset, Dossier, Format } from "./compiler";
import { beatSeconds, playbooks, referenceTiming, seedScript, seedStoryboard, speakerNames, timelineSrt } from "./storyboard";
import { store, readJob } from "./store";
import { probeMedia } from "@/lib/media-probe";
import { renderNormalizedClip } from "./production-render";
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

it("returns duration and audio immediately when footage is added inside a draft", async () => {
  const { POST } = await import("@/app/api/shop/route");
  const output = join(path, "upload.mp4");
  await renderNormalizedClip({ source: join(process.cwd(), "public/examples/tissue.png"), output,
    video: false, offset: 0, seconds: 2, framing: "fit", audio: true, keepAudio: false });
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(readFileSync(output))], { type: "video/mp4" }), "clip.mp4");
  form.append("role", "footage");
  const request = new Request("http://localhost/api/shop", { method: "POST", body: form,
    headers: { host: "localhost", origin: "http://localhost" } });
  request.headers.set("content-length", String((await request.clone().arrayBuffer()).byteLength));
  const result = await POST(request);
  const asset = await result.json();
  expect(asset).toMatchObject({ name: "clip.mp4", role: "footage", audio: true });
  expect(asset.duration).toBeCloseTo(2, 1);
});

it("holds a single palette PNG frame at full resolution instead of encoding changing noise", async () => {
  const output = join(path, "still.mp4");
  await renderNormalizedClip({
    source: join(process.cwd(), "public/examples/tissue.png"), output,
    video: false, offset: 0, seconds: 2, framing: "fit", audio: true, keepAudio: false,
  });
  const media = await probeMedia(output);
  expect(media).toMatchObject({ width: 1080, height: 1920, hasAudio: true });
  expect(media.duration).toBeCloseTo(2, 1);
  // The earlier repeated palette conversion produced over 15 MB for this two-second still.
  expect(statSync(output).size).toBeLessThan(2_000_000);
});

it("scales contiguous remake ranges to the target without using the reference video as footage", () => {
  const inputs = { opening: "0到3秒，近景", middle: "3–9 秒，展示", ending: "9-12秒，定格", rewrite: "使用自有商品" };
  const draft = { format: "remake" as const, inputs, script: seedScript("remake", inputs, dossier) };
  expect(referenceTiming(inputs)).toEqual([3, 6, 3]);
  const shots = seedStoryboard(draft, assets, 15);
  expect(shots.map(shot => shot.seconds)).toEqual([4, 7, 4]);
  expect(shots.every(shot => !shot.refs.includes("pacing"))).toBe(true);
  for (const middle of ["快切", "4到9秒", "3到2秒", "3到16秒"]) {
    expect(referenceTiming({ ...inputs, middle })).toBeUndefined();
    expect(beatSeconds({ ...draft, inputs: { ...inputs, middle } }, 15)).toEqual([5, 6, 4]);
  }
});

it("keeps even a very uneven reference within the 15-second shot limit", () => {
  const inputs = { opening: "0-1秒", middle: "1-14秒", ending: "14-15秒", rewrite: "自有商品" };
  const draft = { format: "remake" as const, inputs, script: seedScript("remake", inputs, dossier) };
  for (const total of [15, 24, 30, 60, 90]) {
    const shots = seedStoryboard(draft, assets, total);
    expect(shots.every(shot => shot.seconds >= 1 && shot.seconds <= 15)).toBe(true);
    expect(shots.reduce((sum, shot) => sum + shot.seconds, 0)).toBe(total);
  }
});

it("separates the goal and nonhuman obstacle from the drama cast", () => {
  expect(speakerNames("drama", { lead: "小夏想喝冰咖啡", opponent: "午休快结束了，没时间排队" })).toEqual(["小夏", "第二人"]);
  expect(speakerNames("drama", { lead: "小夏，想喝咖啡", opponent: "同事提前关门" })).toEqual(["小夏", "同事"]);
});

it("keeps speaker cues in the action while allowing more reading time for two voices", () => {
  const inputs = { actorA: "小周", actorB: "阿文，室友", setup: "小周把榨汁杯当成水杯", punchline: "阿文说，这是我的榨汁杯" };
  const script = seedScript("skit", inputs, { ...dossier, claims: "蓝色杯盖，透明杯身，蓝色底座。" });
  expect(script[0].lineA).toBe("我把榨汁杯当成水杯");
  expect(script[1].lineB).toBe("这是我的榨汁杯");
  expect(script[1].action).toContain(inputs.punchline);
  const draft = { format: "skit" as const, inputs, script };
  const durations = beatSeconds(draft, 15);
  expect(durations[2]).toBeGreaterThan(5);
  expect(durations.reduce((sum, seconds) => sum + seconds, 0)).toBe(15);
  expect(beatSeconds(draft, 3)).toEqual([1, 1, 1]);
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

it("recovers the same pending shot across revisions, even after redoing the frame", async () => {
  const { readProduction } = await import("./production-store");
  const { recentProjectProgress } = await import("./project-progress");
  const { queueMediaVideo, attachVideoTask, checkMediaVideo } = await import("./media-video-store");
  const { spending } = await import("./spending");
  const draft = readProduction("studio");
  const shotId = draft.shots[1].id;
  const model = { provider: "qwen", model: "wan3.0-video", mode: "fixture" } as const;
  const task = await queueMediaVideo(draft.id, shotId, draft.revision, "across", model);
  expect(task.status).toBe("queued");
  const next = saveProduction({ ...draft, title: "修订标题" }, draft.revision);
  expect(recentProjectProgress().find(p => p.id === draft.id)?.shotId).toBe(shotId);
  expect((await queueMediaVideo(draft.id, shotId, next.revision, "another", model)).id).toBe(task.id);
  expect(spending().filter(item => item.id === "video:across")).toMatchObject([{ state: "fixture", cents: 0 }]);
  await expect(queueMediaVideo(draft.id, shotId, next.revision, "changed", { ...model, model: "wan3.0-video-prime" })).rejects.toThrow("原任务");
  const unknown = { ...task, created: Date.now() - 10000, status: "unknown", remoteId: undefined, signature: "obsolete" };
  store().prepare("UPDATE media_video_tasks SET payload=? WHERE id=?").run(JSON.stringify(unknown), task.id);
  expect(() => attachVideoTask("other", task.id, "original")).toThrow();
  expect(attachVideoTask(draft.id, task.id, "original").remoteId).toBe("original");
  expect(() => attachVideoTask(draft.id, task.id, "other")).toThrow();
  expect(await checkMediaVideo(draft.id, task.id)).toMatchObject({ status: "obsolete", actual: { amount: 0 } });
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

it("keeps unresolved tasks visible beyond the history limit without loading old finished tasks", async () => {
  const { videoTasks } = await import("./media-video-store");
  const { readProduction } = await import("./production-store");
  const { recentProjectProgress } = await import("./project-progress");
  const draft = readProduction("drama");
  const shotId = draft.shots[1].id;
  const insert = store().prepare("INSERT INTO media_video_tasks VALUES (?,?,?,?)");
  const push = (id: string, status: string) => insert.run(id, draft.id, shotId,
    JSON.stringify({ id, shotId, revision: draft.revision, status }));
  push("unresolved", "submitting");
  push("still-running", "running");
  for (let i = 0; i < 81; i++) push("done-" + i, "ready");
  const tasks = videoTasks(draft.id);
  expect(tasks).toHaveLength(82);
  expect(tasks.find(task => task.id === "unresolved")?.status).toBe("unknown");
  expect(tasks.some(task => task.id === "done-0")).toBe(false);
  const pending: import("./project-progress").OpenTask[] = [];
  expect(recentProjectProgress(undefined, pending).find(item => item.id === draft.id)).toMatchObject({ shotId, taskStatus: "unknown" });
  expect(pending.filter(item => item.id === draft.id && item.taskStatus).map(item => item.taskId))
    .toEqual(["unresolved", "still-running"]);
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
  const { reviewContext } = await import("./project-progress");
  const initial = queueProduction(draft.id, draft.revision, "timeline", [footage, exterior, mock]);
  expect(reviewContext([readJob(initial)])[initial]).toEqual({ revision: draft.revision, changed: false });
  expect(queueProduction(draft.id, draft.revision, "timeline")).toBe(initial);
  selectTimelineVersion(draft, first.id, alternate);
  selectTimelineVersion(draft, first.id, thirdChoice);
  expect(() => queueProduction(draft.id, draft.revision, "timeline", [footage, exterior, mock])).toThrow("选用的镜头版本已变化");
  expect(reviewContext([readJob(initial)])[initial].changed).toBe(true);
  const later = queueProduction(draft.id, draft.revision, "timeline");
  expect(later).not.toBe(initial);
  const { workspace } = await import("./store");
  const { deliveryFilename, deliveryKind } = await import("./delivery-label");
  expect(readJob(initial).submission).toBe(1);
  expect(readJob(later).submission).toBe(2);
  expect(workspace().jobs.find(item => item.id === later)?.submission).toBe(2);
  expect(deliveryKind(readJob(initial))).toBe("来源待核对");
  expect(deliveryFilename(readJob(later), "mp4").slice(0, -4)).toEqual(deliveryFilename(readJob(later), "srt").slice(0, -4));
  expect(deliveryFilename(readJob(later), "mp4")).toContain("送审02");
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
  expect(reviewContext([readJob(initial)])[initial].revision).toBe(revised.revision);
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

it("checks per-shot previews against the exact submitted mock request and rejects stale quotes before spending", async () => {
  const { readProduction } = await import("./production-store");
  const { generationPreview } = await import("./generation-preview");
  const provider = await import("./media-provider");
  const { queueMediaVideo } = await import("./media-video-store");
  const { studioStage, studioPath, promptContext } = await import("./studio-store");
  const { defaultStudio, studioShot } = await import("./studio");
  const base = readProduction("skit");
  const shots = seedStoryboard(base, assets.slice(0,2), 90);
  shots[0].seconds = 3;
  const studio = defaultStudio(base, []);
  const config = studioShot(base,shots[0]);
  studio.shots[shots[0].id] = { ...config, frame:{ ...config.frame,cast:false,ref:"product" },motion:{move:"pull",notes:"保持水平"} };
  const draft = saveProduction({...base,id:"preview",studio,shots},0);
  expect(readProduction(draft.id).shots).toHaveLength(12);
  const shot = draft.shots[0];
  const choice = { provider: "doubao", model:"doubao-seedance-2-5-260628",mode:"fixture" } as const;
  const preview = () => generationPreview(draft,shot,"motion",choice);
  const frame = studioStage(draft,"frame",shot);
  function replaceFrame(token:string) {
    const path = studioPath(draft.id,"frame",token);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,"fixture");
    store().prepare("INSERT OR REPLACE INTO studio_outputs (draftId,scope,step,signature,token) VALUES (?,?,?,?,?)")
      .run(draft.id,shot.id,"frame",frame.signature,token);
  }
  replaceFrame("first");
  const old = preview();
  expect(old.requestSeconds).toBe(4);
  expect(old.spec?.seconds).toBe(3);
  replaceFrame("second");
  const metadata = { provider:"qwen", model:"qwen-image-edit", mode:"fixture", context:promptContext(draft,shot) };
  store().prepare("UPDATE studio_outputs SET media=? WHERE draftId=? AND token='second'").run(JSON.stringify(metadata),draft.id);
  expect(studioStage(draft,"frame",{...shot,direction:"改成双手握住"}).result).toBeUndefined();
  expect(studioStage({...draft,title:"改片名"},"frame",shot).result?.token).toBe("second");
  await expect(queueMediaVideo(draft.id,shot.id,1,"stale",choice,old.spec,old.digest)).rejects.toThrow("重新预览");
  expect(store().prepare("SELECT 1 FROM shop_spend WHERE id='video:stale'").get()).toBeUndefined();
  const now = preview();
  const submit = vi.spyOn(provider,"submitMediaVideo");
  try {
    const task = await queueMediaVideo(draft.id,shot.id,1,"approved",choice,now.spec,now.digest);
    expect(task.submitted?.references).toEqual([{id:"second",label:"本镜首帧"}]);
    expect(task.estimate).toEqual(now.estimate);
    expect(submit).toHaveBeenCalledWith(choice,"approved",now.prompt,"fixture://bound-image",now.spec);
    expect((await queueMediaVideo(draft.id,shot.id,1,"repeat",choice,now.spec,now.digest)).id).toBe(task.id);
    expect(submit).toHaveBeenCalledTimes(1);
  } finally { submit.mockRestore(); }
});

it("takes a selected timeline tail locally and rejects a stale handoff until rollback", async () => {
  const { readProduction } = await import("./production-store");
  const { defaultStudio } = await import("./studio");
  const { studioStage, studioPath } = await import("./studio-store");
  const { renderStudioStep, timelineEdge } = await import("./studio-render");
  const { selectTimelineVersion, timelineClipPath } = await import("./timeline-store");
  const { generationPreview } = await import("./generation-preview");
  const base = readProduction("skit");
  const shots = seedStoryboard(base, assets.slice(0, 2));
  const note = { result: "missing", state: "物品仍在甲手里" } as const;
  shots[0].observations = { original: note };
  shots[1].handoff = { ...note, mode: "continue", useTail: true, versionId: "original", shotId: shots[0].id };
  const draft = saveProduction({ ...base, id: "handoff", studio: defaultStudio(base, []), shots }, 0);
  const [first, second] = draft.shots;
  const original = timelineClipPath(draft.id, "original");
  mkdirSync(dirname(original), { recursive: true });
  await renderNormalizedClip({ source: join(process.cwd(), "public/examples/tissue.png"), output: original,
    video: false, offset: 0, seconds: 1, framing: "fit", audio: true, keepAudio: false });
  for (const id of ["original", "other"]) {
    if (id === "other") writeFileSync(timelineClipPath(draft.id, id), readFileSync(original));
    store().prepare("INSERT INTO timeline_versions VALUES (?,?,?,?)").run(id, draft.id, first.id,
      JSON.stringify({ id, shotId: first.id, source: "image", seconds: 1, title: id, captions: [] }));
  }
  selectTimelineVersion(draft, first.id, "original");
  const render = () => renderStudioStep(draft.id, draft.revision, "frame", second.id);
  await render();
  const token = studioStage(draft, "frame", second).result!.token;
  expect(readFileSync(studioPath(draft.id, "frame", token)).equals(await timelineEdge(original, "last"))).toBe(true);
  const preview = () => generationPreview(draft, second, "motion", {
    provider: "doubao", model: "doubao-seedance-2-5-260628", mode: "fixture",
  });
  expect(preview().references[0].id).toBe(token);
  selectTimelineVersion(draft, first.id, "other");
  expect(preview).toThrow("更新接镜");
  await expect(render()).rejects.toThrow("更新接镜");
  expect(() => queueProduction(draft.id, draft.revision, "timeline")).toThrow("更新接镜");
  selectTimelineVersion(draft, first.id);
  expect(preview().references[0].id).toBe(token);
});

it("blocks new contradictory previews and mock jobs while allowing recovery signature checks", async () => {
  const { readProduction } = await import("./production-store");
  const { defaultStudio, studioShot } = await import("./studio");
  const { renderStudioStep } = await import("./studio-render");
  const { generationPreview } = await import("./generation-preview");
  const base = readProduction("skit");
  const shots = seedStoryboard(base, assets.slice(0, 2));
  const note = { result:"early", state:"已经打开瓶盖", person:"右手持瓶", object:"瓶盖已放桌上", scene:"窗边" } as const;
  shots[0].observations = { a: note };
  const studio = defaultStudio(base, []);
  const spec = studioShot({...base,studio}, shots[0]);
  studio.shots[shots[0].id] = { ...spec, frame:{ ...spec.frame, cast:false }, motion:{move:"still",notes:"镜头推近"} };
  const draft = saveProduction({...base, id:"new-gate", shots, studio}, 0);
  const [shot] = draft.shots;
  expect(readProduction(draft.id).shots[0].observations?.a).toEqual(note);
  const choice = {provider:"qwen", model:"qwen-image-3.0", mode:"fixture"} as const;
  expect(() => generationPreview(draft,shot,"frame",choice)).toThrow("固定机位");
  await expect(renderStudioStep(draft.id,draft.revision,"frame",shot.id)).rejects.toThrow("固定机位");
  expect(generationPreview(draft,shot,"frame",choice,undefined,"recover").signature).toBeTruthy();
  const flash = {provider:"doubao", model:"doubao-seedream-5-0-flash-260915", mode:"fixture"} as const;
  expect(generationPreview(draft,shot,"frame",flash,undefined,"recover")).toMatchObject({
    size:"1080x1920", estimate:{upper:.12},
  });
});

it("rechecks SKU, revision and pending review before changing or undoing a storyboard", async () => {
  const { confirmStoryRepair, latestStoryRepair } = await import("./story-repair-store");
  const { planStoryRepair } = await import("./story-audit");
  const { skillHistory } = await import("./skill-history");
  const { readProduction } = await import("./production-store");
  const base = readProduction("edit");
  const product = {...dossier, facts:"纯手动，白色盒身"};
  const db=store();
  const update = (facts:string) => db.prepare("UPDATE dossiers SET facts=? WHERE id=?").run(facts,dossier.id);
  update(product.facts);
  try {
    const draft=saveProduction({...base,id:"repair-case",shots:base.shots.map((s,i)=>i?s:{...s,direction:"插电启动"})},0);
    const {edits}=planStoryRepair(draft, product);
    expect(edits).toHaveLength(1);
    const preview={skuId:product.id,facts:product.facts,guardrails:product.guardrails,edits};
    const accept=()=>confirmStoryRepair(draft.id,1,false,preview);
    expect(()=>confirmStoryRepair(draft.id,1,false,{...preview,edits:[]})).toThrow("返工建议");
    update("全新资料");
    expect(accept).toThrow("商品资料");
    update(product.facts);
    db.prepare("INSERT INTO script_reviews VALUES (?,?,?,?)").run("pending",draft.id,1,"{}");
    expect(accept).toThrow("评审");
    db.prepare("DELETE FROM script_reviews WHERE id=?").run("pending");
    for(const shot of draft.shots) {
      const file=shotPath(draft,shot);
      mkdirSync(dirname(file),{recursive:true});
      writeFileSync(file,"test placeholder");
    }
    expect(()=>queueProduction(draft.id,1)).toThrow("剧情核对");
    const saved=accept();
    expect(saved.shots[0].direction).toBe("展示手动操作");
    expect(latestStoryRepair(draft.id)?.edits).toEqual(edits);
    expect(accept).toThrow("草稿有更新");
    expect(confirmStoryRepair(draft.id,2,true,preview).shots).toEqual(draft.shots);
    expect(latestStoryRepair(draft.id)?.undone).toBe(true);
    expect(()=>confirmStoryRepair(draft.id,3,true,preview)).toThrow("只能撤回");
    expect(skillHistory(draft.id).filter(r=>r.skill==="story.repair")).toHaveLength(2);
  } finally { update(dossier.facts); }
});
