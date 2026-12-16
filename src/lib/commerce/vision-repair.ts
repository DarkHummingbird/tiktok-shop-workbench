import { assertShotReady } from "./shot-check";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, renameSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { probeMedia } from "@/lib/media-probe";
import { withComposeSlot } from "@/lib/video-composer/composer";
import { shotPrompts } from "./shot-prompts";
import { recordSkill } from "./skill-history";
import { store } from "./store";
import { timelineEdge } from "./studio-render";
import type { TimelineVersion } from "./timeline";
import { assertHandoff, readTimelineVersion, selectTimelineVersion, timelineClipPath, timelineInputSignature } from "./timeline-store";
import { matchingReport } from "./vision-report";
import { visionInputs } from "./vision-review";

type Repair = NonNullable<TimelineVersion["visionRepair"]>;
type Target = { project: string; revision: number; versions: unknown; reportId: string; shotId: string };

function targetOf(target: Target) {
  const { project, revision, versions, reportId, shotId } = target;
  const { draft, clips, dossier, bindings, timeline } = visionInputs(project, revision, versions);
  const report = matchingReport(draft, clips, dossier);
  if (!report || report.id !== reportId) throw new Error("质检记录已变化，请重新质检");
  const index = draft.shots.findIndex(shot => shot.id === shotId);
  const row = report.rows[index];
  if (!row?.readable || row.shotId !== shotId) throw new Error("请先确认本镜选版可读");
  const axes = row.checks.filter(check => check.status === "issue" || check.status === "recheck").map(check => check.axis);
  if (!axes.length) throw new Error("本镜没有可用的模拟返工建议");
  const shot = draft.shots[index];
  assertHandoff(draft, shot);
  if (timeline[shotId].needsReview) throw new Error("请先核对本镜旧版是否仍适用");
  return { draft, shot, axes, dossier, bindings, base: clips[index], previous: clips[index-1], index };
}

const execute = promisify(execFile);

// Simulate the requested shot with deterministic camera treatments only.
// Never feed operator text to the filter graph. Keep the original audio stream.
async function renderCandidate(project: string, source: TimelineVersion, repair: Repair, file: string) {
  const start = file + ".png";
  try {
    const bridge = repair.effect === "bridge";
    if (bridge) {
      if (!repair.previousId) throw new Error("开场镜头没有上镜可衔接");
      await writeFile(start, await timelineEdge(timelineClipPath(project, repair.previousId), "last"));
    }
    const filter = bridge
      ? "[1:v]format=rgba,fade=t=out:st=0:d=0.25:alpha=1[lead];[0:v][lead]overlay=shortest=1[out]"
      : repair.effect === "move"
        ? `[0:v]scale=1152:2048,crop=1080:1920:x='36+32*sin(PI*t/${source.seconds})':y=64[out]`
        : "[0:v]crop=1026:1824,scale=1080:1920[out]";
    await withComposeSlot(() => execute(ffmpegBin(), [
      "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", timelineClipPath(project, source.id),
      ...(bridge ? ["-loop", "1", "-framerate", "24", "-i", start] : []),
      "-filter_complex_threads", "1", "-filter_complex", filter, "-map", "[out]", "-map", "0:a:0?",
      "-t", String(source.seconds), "-r", "24", "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast",
      "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", file,
    ], { timeout: 90_000 }));
    const probe = await probeMedia(file);
    if (probe.width !== 1080 || probe.height !== 1920 || Math.abs(probe.duration - source.seconds) > 0.1 || !probe.hasAudio)
      throw new Error("返工候选的时长、画面或音轨不符合原版规格");
  } finally { await rm(start, { force: true }); }
}

export async function repairVisionShot(target: Target, instruction: string, effect: Repair["effect"]) {
  const { draft, shot, axes, base, previous, dossier, bindings, index } = targetOf(target);
  if (!instruction.trim() || instruction.length > 600) throw new Error("请填写 1 至 600 字返工要求");
  assertShotReady(draft, shot, dossier, instruction);
  const { video } = shotPrompts(draft, shot, dossier, bindings);
  const repair: Repair = {
    reportId: target.reportId, baseId: base.id, previousId: previous?.id, axes, effect,
    instruction, prompt: video + "\n本镜返工要求：" + instruction,
  };
  const id = createHash("sha256").update(JSON.stringify([draft.id, shot.id, repair])).digest("hex");
  const path = timelineClipPath(draft.id, id);
  const existing = readTimelineVersion(draft.id, id);
  if (existing && existsSync(path)) return existing;
  const temp = path + ".tmp." + randomUUID() + ".mp4";
  try {
    await renderCandidate(draft.id, base, repair, temp);
    const version: TimelineVersion = {
      ...base, id, title: `第 ${index+1} 镜 · 视觉返工样片`, source: "studio", purpose: "simulation",
      assetId: null, sourceName: base.title, sourceStart: 0, visionRepair: repair, created: new Date().toISOString(),
      inputSignature: timelineInputSignature(draft, shot, "studio"),
    };
    const db = store();
    return db.transaction(() => {
      targetOf(target);
      const prior = readTimelineVersion(draft.id, id);
      if (prior && existsSync(path)) return prior;
      if (!prior) db.prepare("INSERT INTO timeline_versions VALUES (?,?,?,?)").run(id, draft.id, shot.id, JSON.stringify(version));
      recordSkill(draft.id, { id: "vision.repair", version: 1 }, "成功", `生成第 ${index+1} 镜模拟候选，尚未选用`, shot.id);
      renameSync(temp, path);
      return prior ?? version;
    }).immediate();
  } finally { await rm(temp, { force: true }); }
}

export function adoptRepair(target: Target, versionId: string) {
  store().transaction(() => {
    const { draft, shot, base, index } = targetOf(target);
    const candidate = readTimelineVersion(draft.id, versionId);
    if (candidate?.visionRepair?.reportId !== target.reportId || candidate.visionRepair.baseId !== base.id)
      throw new Error("请选择这次质检对应的返工版本");
    selectTimelineVersion(draft, shot.id, versionId);
    recordSkill(draft.id, { id: "vision.repair", version: 1 }, "已确认", `已选用第 ${index+1} 镜模拟候选，需重新核对`, shot.id);
  }).immediate();
}
