import { cropFields } from "./clip-adjustments";
import { randomUUID } from "node:crypto";
import { renameSync } from "node:fs";
import { rm } from "node:fs/promises";
import { probeMedia } from "@/lib/media-probe";
import { isClipAsset } from "./compiler";
import { draftSnapshot, readProduction } from "./production-store";
import { renderNormalizedClip } from "./production-render";
import { shotLines } from "./storyboard";
import { studioCues } from "./studio";
import { studioPath, studioStage } from "./studio-store";
import { assetPath, store } from "./store";
import { readTimelineVersion, selectTimelineVersion, timelineClipPath, timelineInputSignature } from "./timeline-store";
import { fitStudioCaptions, type ClipCue, type TimelineVersion } from "./timeline";

function shortText(value: unknown, max: number) {
  if (typeof value !== "string" || value.length > max) throw new Error("请检查版本名称与字幕字数");
  return value.trim();
}

export async function createTimelineVersion(draftId: string, revision: number, shotId: string, versionId: string, input: Record<string, unknown>) {
  const draft = readProduction(draftId);
  if (draft.revision !== revision) throw new Error("草稿有更新，请重新打开");
  const shot = draft.shots.find(item => item.id === shotId);
  if (!shot) throw new Error("镜头不存在");
  const existing = readTimelineVersion(draftId, versionId);
  if (existing) {
    if (existing.shotId !== shotId) throw new Error("版本编号已被使用");
    return existing;
  }
  const isStudio = input.source === "studio";
  if (!isStudio && input.source !== "asset") throw new Error("请选择版本来源");
  const { bindings } = draftSnapshot(draft);
  const asset = bindings.find(asset => asset.id === input.assetId && asset.role !== "pacing" && asset.role !== "voiceover");
  if (!isStudio && !asset) throw new Error("所选画面素材不属于项目");
  const studioStep = input.studioStep === "motion" ? "motion" : "sync";
  const previous = isStudio && studioStage(draft, studioStep, shot).result;
  if (isStudio && input.studioToken && (!previous || previous.token !== input.studioToken)) throw new Error("镜头预览已更新，请重新核对要选用的版本");
  if (isStudio && !previous) throw new Error("请先生成本镜视频预览");
  const voice = bindings.find(asset => asset.id === input.voiceId && asset.role === "voiceover");
  if (input.voiceId && !voice) throw new Error("配音素材不属于当前项目");
  const seconds = input.seconds;
  const offset = input.sourceStart;
  const framing = input.framing;
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 1 || seconds > 15) throw new Error("版本长度须为 1–15 秒的整数");
  if (typeof offset !== "number" || !Number.isFinite(offset) || offset < 0 || offset > 120) throw new Error("截取起点无效");
  if (framing !== "fit" && framing !== "crop" && framing !== "blur") throw new Error("构图无效");
  const video = isStudio || Boolean(asset && isClipAsset(asset.role));
  const maxDuration = isStudio ? shot.seconds : asset?.duration;
  if (video && offset + seconds > (maxDuration ?? 0) + 0.001) throw new Error("截取区间超出源片长度");
  const source = isStudio ? "studio" : asset?.role === "external" ? "external" : video ? "footage" : "image";
  const sourcePath = previous ? studioPath(draft.id, studioStep, previous.token) : assetPath(asset!);
  const keepAudio = input.keepAudio === true && Boolean((previous && studioStep === "sync") || asset?.audio);
  const title = shortText(input.title, 80) || (isStudio ? "模拟制作" : asset!.name.slice(0, 80));
  const captions = makeCaptions(draft, shot, isStudio, video ? offset : 0, seconds, input.caption);
  const version: TimelineVersion = {
    id: versionId, shotId, title, source, sourceName: isStudio ? (studioStep === "motion" ? "当前逐镜视频" : "当前口型预览") : asset!.name,
    ...(source === "image" && { purpose: input.intentionalStill === true ? "still" as const : "placeholder" as const }),
    ...(previous && { purpose: studioStep === "motion" && previous.modelChoice?.mode === "live"
      ? "generated" as const : "simulation" as const }),
    assetId: isStudio ? null : asset!.id, sourceStart: video ? offset : 0, seconds, framing, ...cropFields(framing, input.crop), keepAudio,
    voiceId: voice?.id ?? null, voiceName: voice?.name ?? null, captions, created: new Date().toISOString(),
    inputSignature: timelineInputSignature(draft, shot, source),
  };
  const output = timelineClipPath(draftId, versionId);
  const temporary = `${output}.${randomUUID()}.mp4`;
  try {
    await renderNormalizedClip({
      source: sourcePath, video, offset: version.sourceStart, seconds, framing, crop: version.crop, keepAudio,
      narration: voice && assetPath(voice), output: temporary, audio: true,
    });
    const rendered = await probeMedia(temporary);
    if (rendered.width !== 1080 || rendered.height !== 1920 || Math.abs(rendered.duration - seconds) > 0.1) {
      throw new Error("源片没有足够的有效画面，请缩短截取区间后重试");
    }
    // Run the file publication and row insert under the same writer lock. A concurrent
    // retry can return the existing immutable version without replacing its media.
    const db = store();
    return db.transaction(() => {
      const latest = readProduction(draftId);
      const saved = readTimelineVersion(draftId, versionId);
      if (saved?.shotId === shotId) return saved;
      if (latest.revision !== revision || saved) throw new Error("草稿或版本已更新，请重新打开");
      // Synchronous rename keeps the clip and its database row under this transaction.
      renameSync(temporary, output);
      db.prepare("INSERT INTO timeline_versions VALUES (?,?,?,?)").run(version.id, draftId, shotId, JSON.stringify(version));
      if (input.select === true) selectTimelineVersion(latest, shotId, version.id);
      return version;
    }).immediate();
  } finally {
    await rm(temporary, { force: true });
  }
}

function makeCaptions(draft: ReturnType<typeof readProduction>, shot: ReturnType<typeof readProduction>["shots"][number],
  studio: boolean, offset: number, seconds: number, override: unknown): ClipCue[] {
  const clean = (text: string) => text.replace(/[<>]/g, "").replace(/\n\s*\n/g, "\n").trim();
  if (override !== undefined) {
    const text = clean(shortText(override, 2000));
    return text ? [{ startSec: 0, endSec: seconds, text }] : [];
  }
  if (studio) {
    return fitStudioCaptions(studioCues({ ...draft, shots: [shot] }), offset, seconds);
  }
  const { lineA, lineB } = shotLines(shot, draft.script);
  const lines = [lineA, lineB].map(clean).filter(Boolean);
  return lines.map((text, i) => ({ startSec: i * seconds / lines.length, endSec: (i + 1) * seconds / lines.length, text }));
}
