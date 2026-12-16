import { clipFraming } from "./clip-adjustments";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { buildVideoFramingFilter } from "@/lib/video-framing";
import { withComposeSlot } from "@/lib/video-composer/composer";
import { assetPath, type Snapshot } from "./store";
import { draftSnapshot, readProduction, shotPath } from "./production-store";
import { isClipAsset } from "./compiler";
import { assertHandoff, timelineClipPath } from "./timeline-store";
import { cuesToSrt, cuesToVtt } from "./timeline";
import { studioPath } from "./studio-store";
import { timelineCues, timelineSrt, type Production, type Shot } from "./storyboard";

const execute = promisify(execFile);

export async function renderMockShot(id: string, shotId: string, revision: number) {
  const draft = readProduction(id);
  if (draft.revision !== revision) throw new Error("草稿已更新，请重新加载");
  const shot = draft.shots.find(shot => shot.id === shotId);
  if (!shot) throw new Error("镜头不存在");
  assertHandoff(draft, shot);
  const output = shotPath(draft, shot);
  if (existsSync(output)) return;
  const { bindings } = draftSnapshot(draft);
  const asset = bindings.find(asset => asset.id === shot.assetId);
  const voice = bindings.find(asset => asset.id === shot.voiceId);
  if (!asset) throw new Error("找不到镜头预览图");
  await renderNormalizedClip({
    source: assetPath(asset), video: isClipAsset(asset.role), offset: shot.sourceStart ?? 0,
    seconds: shot.seconds, framing: shot.framing, crop: shot.crop, keepAudio: Boolean(shot.keepAudio && asset.audio),
    narration: voice && assetPath(voice), output, audio: draft.renderVersion === 2,
  });
}

type NormalizedClip = {
  source: string; video: boolean; offset: number; seconds: number; framing: Shot["framing"]; crop?: Shot["crop"];
  keepAudio: boolean; narration?: string; output: string; audio: boolean;
};

export async function renderNormalizedClip(clip: NormalizedClip) {
  const input = clip.video
    ? ["-protocol_whitelist", "file", "-f", "mov", "-ss", String(clip.offset), "-i", clip.source]
    : ["-framerate", "24", "-i", clip.source];
  const temporary = `${clip.output}.${crypto.randomUUID()}.mp4`;
  try {
    await mkdir(dirname(clip.output), { recursive: true });
    let filter = buildVideoFramingFilter(1080, 1920, clipFraming(clip.framing, clip.crop));
    if (!clip.video) {
      // Expand indexed PNGs before scaling. Repeating the input can cause frame-to-frame
      // palette noise, so clone one fully composed frame for the duration of the still.
      if (/\.png$/i.test(clip.source)) filter = filter.replace("[0:v:0]", "[0:v:0]format=rgba,");
      filter += ";[vout]trim=end_frame=1,tpad=stop_mode=clone:stop=-1[still]";
    }
    const sourceAudio = clip.video && clip.keepAudio ? "0:a:0" : "1:a:0";
    if (clip.narration) filter += `;[${sourceAudio}]volume=0.3[background];[background][2:a:0]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95,apad[mix]`;
    const audioArgs = clip.audio
      ? ["-map", clip.narration ? "[mix]" : sourceAudio, ...(!clip.narration ? ["-af", "apad"] : []), "-ac", "2", "-ar", "48000", "-c:a", "aac"]
      : ["-an"];
    await withComposeSlot(() => execute(ffmpegBin(), [
      "-nostdin", "-v", "error", ...input, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
      ...(clip.narration ? ["-f", "wav", "-i", clip.narration] : []), "-t", String(clip.seconds),
      "-filter_complex_threads", "1", "-filter_complex", filter,
      "-map", clip.video ? "[vout]" : "[still]", ...audioArgs, "-r", "24", "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast",
      "-pix_fmt", "yuv420p", "-metadata", clip.video ? "title=Local footage" : "title=MOCK shot",
      "-movflags", "+faststart", temporary,
    ], { timeout: 90_000 }));
    await rename(temporary, clip.output);
  } finally {
    await rm(temporary, { force: true });
  }
}

export function snapshotSubtitles(snapshot: Snapshot & { production: Production }) {
  if (snapshot.timelineCut) return cuesToSrt(snapshot.timelineCut.captions);
  return snapshot.studioCut?.captions ?? productionSubtitles(snapshot.production);
}

export function snapshotVtt(snapshot: Snapshot & { production: Production }) {
  if (snapshot.timelineCut) return cuesToVtt(snapshot.timelineCut.captions);
  // Older studio snapshots store the exact subtitle track as SRT.
  if (snapshot.studioCut) return "WEBVTT\n\n" + snapshot.studioCut.captions.replace(
    /^(\d{2}:\d{2}:\d{2}),(\d{3}) --> (\d{2}:\d{2}:\d{2}),(\d{3})$/gm, "$1.$2 --> $3.$4");
  const { format, inputs, script, shots } = snapshot.production;
  return cuesToVtt(timelineCues(format, inputs, script, shots));
}

export function productionSubtitles(draft: Production) {
  return timelineSrt(draft.format, draft.inputs, draft.script, draft.shots);
}

export function productionClip(snapshot: Snapshot & { production: Production }, shot: Shot) {
  const timeline = snapshot.timelineCut?.clips.find(item => item.shotId === shot.id);
  if (timeline) return timelineClipPath(snapshot.production.id, timeline.id);
  const generated = snapshot.studioCut?.clips.find(item => item.id === shot.id);
  return generated ? studioPath(snapshot.production.id, "sync", generated.token) : shotPath(snapshot.production, shot);
}

export function productionClipSeconds(snapshot: Snapshot, shot: Shot) {
  return snapshot.timelineCut?.clips.find(item => item.shotId === shot.id)?.seconds ?? shot.seconds;
}

export async function assembleProduction(snapshot: Snapshot & { production: Production }, output: string) {
  const draft = snapshot.production;
  const directory = dirname(output);
  const manifest = join(directory, `${crypto.randomUUID()}.ffconcat`);
  const subtitle = `${manifest}.srt`;
  await mkdir(directory, { recursive: true });
  try {
    const files = draft.shots.flatMap(shot => [`file '${productionClip(snapshot, shot).replaceAll("'", "'\\''")}'`, `duration ${productionClipSeconds(snapshot, shot)}`]);
    const duration = draft.shots.reduce((sum, shot) => sum + productionClipSeconds(snapshot, shot), 0);
    await writeFile(manifest, files.join("\n"));
    const srt = snapshotSubtitles(snapshot);
    if (srt) await writeFile(subtitle, srt);
    await withComposeSlot(() => execute(ffmpegBin(), [
      "-nostdin", "-v", "error", "-f", "concat", "-safe", "0", "-i", manifest,
      ...(srt ? ["-f", "srt", "-i", subtitle, "-map", "0:v:0", "-map", "0:a:0?", "-map", "1:s:0", "-c:s", "mov_text"] : []),
      "-t", String(duration), "-c:v", "copy", "-metadata", "title=Shop workbench - local edit", "-movflags", "+faststart", output,
    ], { timeout: 90_000 }));
  } finally {
    await Promise.all([rm(manifest, { force: true }), rm(subtitle, { force: true })]);
  }
}
