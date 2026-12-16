import { reserveSpend, finishSpend } from "./spending";
import { createHash } from "node:crypto";
import { videoEstimate } from "./cost-estimate";
import { seedanceRate, videoGenerationSpec, type MediaChoice, type ShopVideoTask, type VideoResolution } from "./media-catalog";
import { imageInput, queryMediaVideo, submitMediaVideo, type MediaVideoUsage } from "./media-provider";
import { readProduction } from "./production-store";
import { renderStudioStep } from "./studio-render";
import { studioPath, studioStage } from "./studio-store";
import { generationPreview, verifyPreview } from "./generation-preview";
import { recordTaskEvent, store } from "./store";

type VideoRecord = ShopVideoTask & { draftId: string; signature: string };

const inflight = new Set<string>();

function readTask(id: string): VideoRecord | undefined {
  const row = store().prepare("SELECT payload FROM media_video_tasks WHERE id=?").get(id) as { payload: string } | undefined;
  return row && JSON.parse(row.payload);
}

function update(task: VideoRecord, fields: Partial<ShopVideoTask>) {
  const next = { ...task, ...fields };
  store().prepare("UPDATE media_video_tasks SET payload=? WHERE id=?").run(JSON.stringify(next), task.id);
  if (next.status !== task.status || next.error !== task.error) recordTaskEvent(task.id, "media-video", next.status, next.error ?? "");
  return next;
}

export function videoTasks(draftId: string): ShopVideoTask[] {
  // Keep pending tasks visible to both recovery and submission deduplication even on long projects.
  const rows = store().prepare(`SELECT payload FROM media_video_tasks WHERE draftId=? AND (
    rowid IN (SELECT rowid FROM media_video_tasks WHERE draftId=? ORDER BY rowid DESC LIMIT 80)
    OR json_extract(payload, '$.status') IN ('queued','running','submitting','unknown')
  ) ORDER BY rowid DESC`).all(draftId, draftId) as {payload: string}[];
  return rows.map(row => {
    const task = JSON.parse(row.payload) as VideoRecord;
    if (task.status === "submitting" && !inflight.has(task.id)) {
      return { ...task, status: "unknown", error: "提交结果未知。请先核对供应商控制台。" };
    }
    return task;
  });
}

export async function queueMediaVideo(draftId: string, shotId: string, revision: number, id: string, choice: MediaChoice, input?: unknown, expected?: unknown) {
  const draft = readProduction(draftId);
  const shot = draft.shots.find(item => item.id === shotId);
  if (!shot || draft.revision !== revision) throw new Error("镜头或版本已变化，请先保存");
  const spec = videoGenerationSpec(choice, input, shot.seconds);
  const already = readTask(id);
  if (already) {
    if (already.draftId !== draftId || already.shotId !== shotId || already.revision !== revision ||
      already.provider !== choice.provider || already.model !== choice.model || already.mode !== choice.mode ||
      JSON.stringify(already.spec) !== JSON.stringify(spec)) throw new Error("请求编号已被使用");
    return already;
  }
  const preview = generationPreview(draft, shot, "motion", choice, spec);
  if (expected !== undefined || choice.mode === "live") verifyPreview(preview, expected);
  const { signature, version, prompt, references, requestSeconds, digest, estimate } = preview;
  const existing = videoTasks(draftId).find(task => task.shotId === shotId
    && (task.status === "queued" || task.status === "running" || task.status === "submitting" || task.status === "unknown"));
  if (existing) {
    if ((existing as VideoRecord).signature === signature && existing.provider === choice.provider && existing.model === choice.model && existing.mode === choice.mode &&
      JSON.stringify(existing.spec) === JSON.stringify(spec)) return existing;
    throw new Error("本镜已有进行中或结果未知的任务，请先确认原任务");
  }

  const task: VideoRecord = { ...choice, id, draftId, shotId, revision, spec, signature, created: Date.now(), status: "submitting", estimate,
    submitted: { version, prompt, references, requestSeconds, digest } };
  const db = store();
  db.transaction(() => {
    if (videoTasks(draftId).some(item => item.shotId === shotId && ["queued","running","submitting","unknown"].includes(item.status)))
      throw new Error("本镜已有任务，请先查询");
    reserveSpend("video:" + id, "逐镜视频", { ...draft, projectId: draftId }, choice, task.estimate);
    db.prepare("INSERT INTO media_video_tasks VALUES (?,?,?,?)").run(id, draftId, shotId, JSON.stringify(task));
  }).immediate();
  recordTaskEvent(id, "media-video", "submitting");
  inflight.add(task.id);
  try {
    let image: string;
    try {
      image = await imageInput(choice, studioPath(draftId, "frame", references[0].id));
    } catch (failure) {
      finishSpend("video:" + id, 0, "cancelled");
      return update(task, { status: "failed", error: message(failure) });
    }
    const remoteId = await submitMediaVideo(choice, id, prompt, image, spec);
    return update(task, { remoteId, status: "queued" });
  } catch (failure) {
    return update(task, { status: "unknown", error: message(failure) });
  } finally {
    inflight.delete(task.id);
  }
}

function settledCost(task: VideoRecord, usage: MediaVideoUsage): ShopVideoTask["actual"] {
  if (task.mode === "fixture") return { amount: 0, currency: "CNY", basis: "模拟回包不计费", status: "settled" };
  if (task.provider === "doubao" && typeof usage?.completion_tokens === "number") {
    const resolution = task.spec?.resolution ?? "720p";
    const rate = seedanceRate(task.model, resolution);
    return { amount: usage.completion_tokens * rate / 1_000_000, currency: "CNY", status: "settled",
      basis: `厂商返回 ${usage.completion_tokens} 输出 Token，按 ${rate} 元/百万 Token 计算` };
  }
  const seconds = usage?.output_video_duration ?? usage?.duration;
  const sr = Number(usage?.SR);
  if (task.provider === "qwen" && seconds && [480, 720, 1080].includes(sr)) {
    const resolution = `${sr}p` as VideoResolution;
    const estimate = videoEstimate({ ...task, model: usage?.served_model ?? task.model }, { seconds, resolution });
    return { amount: estimate.upper, currency: "CNY", basis: `按厂商返回 ${seconds} 秒、${resolution} 及实际服务模型计算`, status: "settled" };
  }
  return { currency: "CNY", basis: "厂商未返回足够用量，请按控制台账单对账", status: "pending" };
}

function message(failure: unknown) {
  return failure instanceof Error ? failure.message : "查询供应商任务失败";
}

export function attachVideoTask(draftId: string, id: string, remoteId: string) {
  const db = store();
  return db.transaction(() => {
    const task = readTask(id);
    if (!task || task.draftId !== draftId || inflight.has(id) || task.remoteId ||
      !["unknown", "submitting"].includes(task.status)) throw new Error("仅可补录提交结果未知的原任务");
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(remoteId)) throw new Error("厂商任务号格式有误");
    if (db.prepare("SELECT 1 FROM media_video_tasks WHERE json_extract(payload,'$.provider')=? AND json_extract(payload,'$.remoteId')=?")
      .get(task.provider, remoteId)) throw new Error("厂商编号已关联其他任务");
    return update(task, { status: "queued", remoteId, error: undefined });
  }).immediate();
}

export async function checkMediaVideo(draftId: string, id: string) {
  const task = readTask(id);
  if (!task || task.draftId !== draftId) throw new Error("找不到该项目的视频任务");
  if (!task.remoteId || !["queued", "running"].includes(task.status) || inflight.has(task.id)) return task;
  inflight.add(task.id);
  try {
    const result = await queryMediaVideo(task, task.remoteId, Date.now() - task.created);
    if (result.status === "failed") return update(task, { status: "failed", error: "供应商任务失败，请检查首帧和模型权限后再试。" });
    if (result.status === "running") return update(task, { status: "running", error: undefined });
    const draft = readProduction(draftId);
    const shot = draft.shots.find(item => item.id === task.shotId);
    let signature: string | undefined;
    if (shot) {
      try {
        const current = studioStage(draft, "motion", shot).signature;
        signature = task.submitted ? generationPreview(draft, shot, "motion", task, task.spec, "recover").signature
          : task.spec ? createHash("sha256").update(JSON.stringify([current, task.spec])).digest("hex") : current;
      } catch { /* the input is no longer current */ }
    }
    const actual = settledCost(task, result.usage);
    if (actual?.amount !== undefined) finishSpend("video:" + id, actual.amount, "calculated");
    if (!shot || signature !== task.signature) {
      return update(task, { status: "obsolete", actual, error: "任务已完成，但首帧或镜头设置已改变。旧任务不会覆盖新输入。" });
    }
    await renderStudioStep(draftId, draft.revision, "motion", shot.id, task, result.url);
    return update(task, { status: "ready", error: undefined, actual, outputToken: studioStage(draft, "motion", shot).result?.token });
  } catch (failure) {
    return update(task, { status: "running", error: message(failure) });
  } finally {
    inflight.delete(task.id);
  }
}
