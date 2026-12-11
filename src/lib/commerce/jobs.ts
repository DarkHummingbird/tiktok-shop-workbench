import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { AtlasCloudProvider } from "@/lib/providers/atlas-cloud";
import { downloadProviderVideo } from "@/lib/providers/video-download";
import { getUploadsDir } from "@/lib/paths";
import { renderPlatformExport } from "@/lib/platform-export";
import { PLATFORM_SPECS } from "@/lib/platform-specs";
import { DEFAULT_VIDEO_FRAMING } from "@/lib/video-framing";
import { assembleProduction } from "./production-render";
import { assertPublicUrl } from "@/lib/ssrf-guard";
import { recoveryDelayMs, assetPath, jobPath, model, paidConfig, readJob, store, type Job } from "./store";

const run = promisify(execFile);
const safeId = /^[A-Za-z0-9_-]{1,160}$/;

function claim(id: string, allowPaid: boolean) {
  const db = store();
  return db.transaction(() => {
    const job = readJob(id);
    const now = Date.now();
    if (job.status === "submitting" && now - job.updated > recoveryDelayMs) {
      db.prepare("UPDATE jobs SET status='uncertain', error=? WHERE id=?")
        .run("上次提交结果未知，请在 Atlas 控制台核对", id);
      return null;
    }
    const recoverable = job.status === "working" && now - job.updated > recoveryDelayMs;
    if (!recoverable && !["queued", "submitted"].includes(job.status) && !(job.status === "failed" && job.mode === "mock")) return null;
    const submit = job.mode === "atlas" && job.status === "queued";
    if (submit && !allowPaid) throw new Error("请明确确认 Atlas 提交");
    if (job.mode === "atlas" && !paidConfig()) throw new Error("Atlas 未启用");
    if (submit) {
      if (job.quoted !== paidConfig()!.rate * job.snapshot.duration) {
        throw new Error("当前成本配置与任务报价不同，请先核对并取消该待提交任务");
      }
      const { cap, committed, payload } = db.prepare(`SELECT cap, account_profiles.payload, (
        SELECT SUM(COALESCE(actual,quoted)) FROM jobs WHERE accountId=accounts.id
      ) AS committed FROM accounts LEFT JOIN account_profiles USING(id) WHERE id=?`).get(job.accountId) as { cap: number; committed: number; payload: string | null };
      const perJob = payload ? JSON.parse(payload).jobCap as number | undefined : undefined;
      if (perJob && job.quoted > perJob) throw new Error("当前单条任务上限低于任务报价");
      if (committed > cap) throw new Error("当前账号预算低于占用额，请调整预算或取消待提交任务");
    }
    db.prepare("UPDATE jobs SET status=?, updated=?, error='' WHERE id=?")
      .run(submit ? "submitting" : "working", now, id);
    return { ...job, updated: now, submit };
  }).immediate();
}

export async function stepJob(id: string, allowPaid = false) {
  const job = claim(id, allowPaid);
  if (!job) return readJob(id);
  const db = store();
  const update = (status: Job["status"], error = "", remoteId = job.remoteId) => {
    db.prepare("UPDATE jobs SET status=?, error=?, remoteId=?, updated=? WHERE id=? AND updated=? AND status=?")
      .run(status, error, remoteId, Date.now(), id, job.updated, job.submit ? "submitting" : "working");
  };
  const output = jobPath(id);
  const temporary = `${output}.${crypto.randomUUID()}.mp4`;
  try {
    if (job.mode === "mock") {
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
    } else {
      const provider = new AtlasCloudProvider({ name: "atlas-cloud", baseUrl: "", apiKey: paidConfig()!.apiKey });
      if (job.submit) {
        // Upload only after operator confirmation. An upload error occurs before generation is attempted.
        let attempted = false;
        try {
          const refs = await Promise.all(job.snapshot.bindings.map(async asset => ({
            role: asset.role, url: await provider.uploadLocalMedia(assetPath(asset), AbortSignal.timeout(90_000)),
          })));
          attempted = true;
          const result = await provider.submitVideoTask({
            modelId: model, mode: "video-to-video", prompt: job.snapshot.prompt,
            width: 720, height: 1280, duration: job.snapshot.duration, audioEnabled: true,
            referenceImageUrls: refs.filter(asset => asset.role !== "pacing").map(asset => asset.url),
            referenceVideoUrls: refs.filter(asset => asset.role === "pacing").map(asset => asset.url),
          });
          if (!safeId.test(result.taskId)) throw new Error("无效的远程任务编号");
          update("submitted", "", result.taskId);
        } catch (error) {
          update(attempted ? "uncertain" : "queued",
            attempted ? "提交结果未知。请到 Atlas 控制台核对，避免重复扣费" : "参考素材上传失败，可重新提交");
          console.error("Shop Atlas submission failed", error instanceof Error ? error.name : "Unknown");
        }
      } else {
        const status = await provider.getTaskStatus(job.remoteId!);
        if (status.status === "failed" || status.status === "cancelled") {
          update("failed", "Atlas 任务终止，请核对供应商账单");
        } else if (status.status === "completed") {
          if (!existsSync(output)) {
            const url = status.result && "videoUrls" in status.result ? status.result.videoUrls[0] : undefined;
            if (!url) throw new Error("Atlas 成片地址暂不可用");
            await assertPublicUrl(url);
            const localUrl = await downloadProviderVideo(url, {});
            await renderPlatformExport({
              sourcePath: join(getUploadsDir(), "provider-videos", localUrl.split("/").at(-1)!),
              outputPath: output, target: PLATFORM_SPECS.tiktok, framing: DEFAULT_VIDEO_FRAMING,
              signal: AbortSignal.timeout(10 * 60_000),
            });
          }
          update("review");
        } else {
          update("submitted");
        }
      }
    }
  } catch (error) {
    console.error("Shop video task failed", error instanceof Error ? error.name : "Unknown");
    update(job.mode === "mock" ? "failed" : "submitted",
      job.mode === "mock" ? "模拟视频渲染失败，请检查 FFmpeg 和原图" : "查询或导出暂未完成，可继续查询原任务");
  } finally {
    await rm(temporary, { force: true });
  }
  return readJob(id);
}

export function attachRemote(id: string, remoteId: string) {
  if (!safeId.test(remoteId)) throw new Error("Atlas 任务编号无效");
  const db = store();
  db.transaction(() => {
    if (db.prepare("SELECT 1 FROM jobs WHERE remoteId=?").get(remoteId)) throw new Error("该 Atlas 任务已绑定");
    const result = db.prepare("UPDATE jobs SET remoteId=?, status='submitted', updated=?, error='' WHERE id=? AND status='uncertain'")
      .run(remoteId, Date.now(), id);
    if (!result.changes) throw new Error("只有提交结果不明的任务可补录编号");
  }).immediate();
}
