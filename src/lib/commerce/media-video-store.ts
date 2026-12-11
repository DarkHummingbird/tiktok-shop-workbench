import { createHash } from "node:crypto";
import { videoEstimate } from "./cost-estimate";
import { videoGenerationSpec, type MediaChoice, type ShopVideoTask } from "./media-catalog";
import { imageInput, queryMediaVideo, submitMediaVideo } from "./media-provider";
import { readProduction } from "./production-store";
import { renderStudioStep } from "./studio-render";
import { studioPath, studioStage } from "./studio-store";
import { studioShot } from "./studio";
import { store } from "./store";

type VideoRecord = ShopVideoTask & { draftId: string; signature: string };

const inflight = new Set<string>();

function readTask(id: string): VideoRecord | undefined {
  const row = store().prepare("SELECT payload FROM media_video_tasks WHERE id=?").get(id) as { payload: string } | undefined;
  return row && JSON.parse(row.payload);
}

function update(task: VideoRecord, fields: Partial<ShopVideoTask>) {
  const next = { ...task, ...fields };
  store().prepare("UPDATE media_video_tasks SET payload=? WHERE id=?").run(JSON.stringify(next), task.id);
  return next;
}

export function videoTasks(draftId: string): ShopVideoTask[] {
  const rows = store().prepare("SELECT payload FROM media_video_tasks WHERE draftId=? ORDER BY rowid DESC LIMIT 80").all(draftId) as {payload: string}[];
  return rows.map(row => {
    const task = JSON.parse(row.payload) as VideoRecord;
    if (task.status === "submitting" && !inflight.has(task.id)) {
      return { ...task, status: "unknown", error: "提交结果未知。请先核对供应商控制台。" };
    }
    return task;
  });
}

export async function queueMediaVideo(draftId: string, shotId: string, revision: number, id: string, choice: MediaChoice, input?: unknown) {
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
  const signature = createHash("sha256").update(JSON.stringify([studioStage(draft, "motion", shot).signature, spec])).digest("hex");
  const existing = videoTasks(draftId).find(task => task.shotId === shotId && task.revision === revision
    && (task.status === "queued" || task.status === "running" || task.status === "submitting" || task.status === "unknown"));
  if (existing) {
    if (existing.provider === choice.provider && existing.model === choice.model && existing.mode === choice.mode &&
      JSON.stringify(existing.spec) === JSON.stringify(spec)) return existing;
    throw new Error("本镜已有进行中或结果未知的任务，请先确认原任务");
  }
  const frame = studioStage(draft, "frame", shot).result!;
  const task: VideoRecord = { ...choice, id, draftId, shotId, revision, spec, signature, created: Date.now(), status: "submitting", estimate: videoEstimate(choice, spec) };
  store().prepare("INSERT INTO media_video_tasks VALUES (?,?,?,?)").run(id, draftId, shotId, JSON.stringify(task));
  inflight.add(task.id);
  try {
    let image: string;
    try {
      image = await imageInput(choice, studioPath(draftId, "frame", frame.token));
    } catch (failure) {
      return update(task, { status: "failed", error: message(failure) });
    }
    const remoteId = await submitMediaVideo(choice, id, studioShot(draft, shot).motion.notes || shot.direction, image, spec);
    return update(task, { remoteId, status: "queued" });
  } catch (failure) {
    return update(task, { status: "unknown", error: message(failure) });
  } finally {
    inflight.delete(task.id);
  }
}

function message(failure: unknown) {
  return failure instanceof Error ? failure.message : "查询供应商任务失败";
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
        signature = task.spec ? createHash("sha256").update(JSON.stringify([current, task.spec])).digest("hex") : current;
      } catch { /* the input is no longer current */ }
    }
    if (!shot || signature !== task.signature) {
      return update(task, { status: "obsolete", error: "任务已完成，但首帧或镜头设置已改变。旧任务不会覆盖新输入。" });
    }
    await renderStudioStep(draftId, draft.revision, "motion", shot.id, task, result.url);
    return update(task, { status: "ready", error: undefined, outputToken: studioStage(draft, "motion", shot).result?.token });
  } catch (failure) {
    return update(task, { status: "running", error: message(failure) });
  } finally {
    inflight.delete(task.id);
  }
}
