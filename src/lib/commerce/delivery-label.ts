import type { Job } from "./store";
import { clipSourceLabel, cutSummary } from "./timeline";

export function deliveryKind(job: Job) {
  const clips = job.snapshot.timelineCut?.clips;
  if (clips?.length) {
    if (cutSummary(clips).sample) return "样片";
    if (clips.some(clip => clipSourceLabel(clip) === "来源待核对")) return "来源待核对";
    return "成片";
  }
  if (job.snapshot.studioCut || (!job.snapshot.production && job.mode === "mock")) return "样片";
  return job.mode === "atlas" && !job.snapshot.production ? "成片" : "来源待核对";
}

export function deliveryLabel(job: Job) {
  return deliveryKind(job) + (job.submission ? " · 送审 " + job.submission : " · 方案 " + job.snapshot.variant);
}

export function deliveryFilename(job: Job, extension: "mp4" | "srt" | "vtt") {
  const { account, dossier, production } = job.snapshot;
  const parts = [account.name, dossier.sku, production?.title ?? dossier.name, deliveryKind(job),
    job.submission ? "送审" + String(job.submission).padStart(2, "0") : "方案" + job.snapshot.variant, job.id.slice(0, 8)];
  return parts.map(part => Array.from(part.normalize("NFC").replace(/^@/, "").replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "-")).slice(0, 16).join("")).join("_") + "." + extension;
}
