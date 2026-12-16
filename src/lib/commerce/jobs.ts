import { execFile } from "node:child_process";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { assembleProduction } from "./production-render";
import { recoveryDelayMs, assetPath, jobPath, readJob, store, type Job } from "./store";

const run = promisify(execFile);
function claim(id: string) {
  const db = store();
  return db.transaction(() => {
    const job = readJob(id);
    if (job.mode !== "mock") throw new Error("历史平台已停用，请在原平台核对任务和账单");
    const now = Date.now();
    const recoverable = job.status === "working" && now - job.updated > recoveryDelayMs;
    if (!recoverable && !["queued", "failed"].includes(job.status)) return null;
    db.prepare("UPDATE jobs SET status='working', updated=?, error='' WHERE id=?").run(now, id);
    return { ...job, updated: now };
  }).immediate();
}

export async function stepJob(id: string) {
  const job = claim(id);
  if (!job) return readJob(id);
  const db = store();
  const update = (status: Job["status"], error = "") => {
    db.prepare("UPDATE jobs SET status=?, error=?, updated=? WHERE id=? AND updated=? AND status='working'")
      .run(status, error, Date.now(), id, job.updated);
  };
  const output = jobPath(id);
  const temporary = `${output}.${crypto.randomUUID()}.mp4`;
  try {
    await mkdir(dirname(output), { recursive: true });
    if (job.snapshot.production) {
      await assembleProduction({ ...job.snapshot, production: job.snapshot.production }, temporary);
    } else {
      const product = job.snapshot.bindings.find(asset => asset.role === "product")!;
      await run(ffmpegBin(), [
        "-nostdin", "-v", "error", "-loop", "1", "-framerate", "24", "-i", assetPath(product),
        "-t", String(job.snapshot.duration), "-vf",
        "scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x131C29,setsar=1",
        "-an", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-metadata", "title=MOCK - local slideshow", "-movflags", "+faststart", temporary,
      ], { timeout: 120_000 });
    }
    await rename(temporary, output);
    update("review");
  } catch (error) {
    console.error("Shop video task failed", error instanceof Error ? error.name : "Unknown");
    update("failed", "模拟视频渲染失败，请检查 FFmpeg 和原图");
  } finally {
    await rm(temporary, { force: true });
  }
  return readJob(id);
}
