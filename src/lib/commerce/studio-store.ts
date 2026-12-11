import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { commerceDir, store } from "./store";
import type { Production, Shot } from "./storyboard";
import { studioShot, studioSrt, studioSteps, type StageOutput, type StudioProgress, type StudioStep } from "./studio";

export function studioPath(id: string, step: StudioStep, token: string) {
  return join(commerceDir(), "studio", id, `${step}-${token}.${studioSteps[step].extension}`);
}

export function studioStage(draft: Production, step: StudioStep, shot?: Shot) {
  if (!draft.studio) throw new Error("请先建立模拟制作设置");
  const scope = shot?.id ?? "project";
  const config = shot && studioShot(draft, shot);
  let value: unknown;
  if (step === "cast") value = draft.studio.cast;
  else if (!config || !shot) throw new Error("镜头不存在");
  else if (step === "frame") {
    const cast = config.frame.cast ? studioStage(draft, "cast").result : undefined;
    if (config.frame.cast && !cast) throw new Error("请先模拟角色定妆");
    value = [config.frame, cast?.token, config.frame.ref === shot.assetId ? shot.sourceStart : 0];
  } else if (step === "motion") {
    const frame = studioStage(draft, "frame", shot).result;
    if (!frame) throw new Error("请先模拟首帧");
    value = [config.motion, frame.token, shot.seconds];
  } else if (step === "voice") value = [config.voice, shot.seconds];
  else {
    const motion = studioStage(draft, "motion", shot).result;
    const voice = studioStage(draft, "voice", shot).result;
    if (!motion || !voice) throw new Error("请先模拟逐镜视频与配音");
    value = [config.sync, motion.token, voice.token, draft.studio.cast.map(role => role.palette)];
  }
  const signature = createHash("sha256").update(JSON.stringify([step, value])).digest("hex");
  const row = store().prepare("SELECT token,media FROM studio_outputs WHERE draftId=? AND scope=? AND step=? AND signature=?")
    .get(draft.id, scope, step, signature) as (StageOutput & { media: string | null }) | undefined;
  const result: StageOutput | undefined = row && existsSync(studioPath(draft.id, step, row.token))
    ? { token: row.token, ...(row.media ? { modelChoice: JSON.parse(row.media) } : {}) } : undefined;
  return { scope, signature, result };
}

export function studioProgress(draft: Production): StudioProgress {
  if (!draft.studio) return { shots: {} };
  const cast = studioStage(draft, "cast").result;
  const shots: StudioProgress["shots"] = {};
  for (const shot of draft.shots) {
    const outputs: StudioProgress["shots"][string] = {};
    shots[shot.id] = outputs;
    const config = studioShot(draft, shot);
    if (!config.frame.cast || cast) outputs.frame = studioStage(draft, "frame", shot).result;
    if (outputs.frame) outputs.motion = studioStage(draft, "motion", shot).result;
    outputs.voice = studioStage(draft, "voice", shot).result;
    if (outputs.motion && outputs.voice) outputs.sync = studioStage(draft, "sync", shot).result;
  }
  return { cast, shots };
}

export function settledStudioCut(draft: Production) {
  const progress = studioProgress(draft);
  if (!progress.cast) throw new Error("请完成角色定妆预览");
  const clips = draft.shots.map(shot => {
    const result = progress.shots[shot.id]?.sync;
    if (!result) throw new Error("请完成每个镜头的口型预览后再合成");
    return { id: shot.id, token: result.token };
  });
  return { clips, captions: studioSrt(draft) };
}
