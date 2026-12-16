import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { probeMedia } from "@/lib/media-probe";
import { detectSceneTimes } from "@/lib/video-composer/contact-sheet";
import { withComposeSlot } from "@/lib/video-composer/composer";
import type { Asset, Category } from "./compiler";
import { referenceBeats } from "./planning";
import { productionClipSeconds } from "./production-render";
import { assetPath, jobPath, type Job } from "./store";

const exec = promisify(execFile);
const side = 48;
const pixelBytes = side * side * 3;

function extract(path: string, time: number | "last", filter: string, output: string[]) {
  return withComposeSlot(async () => (await exec(ffmpegBin(), [
    "-nostdin", "-v", "error", "-threads", "1", "-filter_threads", "1",
    ...(time === "last" ? ["-sseof", "-0.5"] : ["-ss", time.toFixed(4)]),
    "-protocol_whitelist", "file", "-i", path, "-frames:v", "1", "-an", "-vf", time === "last" ? filter + ",reverse" : filter,
    ...output, "pipe:1",
  ], { encoding: "buffer", maxBuffer: 1024 * 1024, timeout: 15000 })).stdout);
}
export async function pixels(path: string, time: number | "last" = 0) {
  const frame = await extract(path, time, `scale=${side}:${side}:flags=area`, ["-f", "rawvideo", "-pix_fmt", "rgb24"]);
  if (frame.length !== pixelBytes) throw new Error("无法读取指定位置的画面");
  return frame;
}
export async function thumbnail(path: string, time: number) {
  const jpg = await extract(path, time, "scale=240:240:force_original_aspect_ratio=decrease:force_divisible_by=2", ["-f", "image2pipe", "-c:v", "mjpeg"]);
  if (!jpg.length) throw new Error("无法读取预览帧");
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

export function paletteOf(frame: Uint8Array) {
  const buckets = new Map<number, { total: number; rgb: [number, number, number] }>();
  for (let i = 0; i < frame.length; i += 3) {
    const r = frame[i], g = frame[i+1], b = frame[i+2];
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bucket = buckets.get(key) ?? { total: 0, rgb: [0,0,0] };
    bucket.total += 1;
    bucket.rgb[0] += r; bucket.rgb[1] += g; bucket.rgb[2] += b;
    buckets.set(key, bucket);
  }
  return [...buckets.values()].sort((a,b) => b.total - a.total).slice(0,5).map(bucket => ({
    hex: "#" + bucket.rgb.map(channel => Math.round(channel/bucket.total).toString(16).padStart(2,"0")).join(""),
    percent: Math.round(bucket.total * 300 / frame.length),
  }));
}

export function frameSimilarity(a: Uint8Array, b: Uint8Array) {
  if (!a.length || a.length !== b.length) throw new Error("抽帧大小不一致");
  let difference = 0;
  for (let i=0; i<a.length; i++) difference += Math.abs(a[i]-b[i]);
  return Math.round(100 * (1 - difference / (255 * a.length)));
}

export const recognitionFields = {
  clothing: ["品类与版型", "面料与纹理", "颜色与标识", "尺码标签"],
  food: ["包装与规格", "配料表与过敏原", "包装形式与实物", "标签文案"],
  general: ["商品形态与部件", "材质与表面", "尺寸与比例", "品牌或标签"],
};

export async function inspectProductImage(asset: Asset, category: Category) {
  const path = assetPath(asset);
  const [info, frame] = await Promise.all([probeMedia(path), pixels(path)]);
  return { assetId: asset.id, width: info.width, height: info.height, palette: paletteOf(frame),
    semantic: recognitionFields[category].map(label => ({ label, value: "" })), source: "local-with-mock-fields" as const };
}

export async function analyzeCompetitor(asset: Asset) {
  const path = assetPath(asset);
  const info = await probeMedia(path);
  if (info.duration <= 0 || info.duration > 15.1) throw new Error("请选择 15 秒以内的参考视频");
  const cuts = (await withComposeSlot(() => detectSceneTimes(path, 0.25, true)))
    .filter(cut => cut >= 0.08 && cut <= info.duration - 0.08).slice(0,11);
  const beats = referenceBeats(cuts, info.duration);
  const shots = [];
  for (const [index, beat] of beats.entries()) {
    const time = beat.start + beat.length * 0.5;
    const [image, first, last] = await Promise.all([
      thumbnail(path, time), pixels(path, beat.start + beat.length * 0.25), pixels(path, beat.start + beat.length * 0.75),
    ]);
    shots.push({ ...beat, time, image, change: 100 - frameSimilarity(first,last), palette: paletteOf(first).slice(0,3),
      mockRole: beats.length === 1 ? "人工标注钩子、演示和收尾" : index === 0 ? "开场钩子候选"
        : index === beats.length - 1 ? "收尾引导候选" : "演示或证明候选" });
  }
  return { assetId: asset.id, duration: info.duration, cuts, shots };
}

export async function checkProductFidelity(job: Job, refs: Asset[]) {
  if (!["review","approved","rejected"].includes(job.status)) throw new Error("请先合成一条成片");
  const production = job.snapshot.production;
  const path = jobPath(job.id);
  const info = await probeMedia(path);
  const references = [];
  for (const ref of refs) references.push({ ref, pixels: await pixels(assetPath(ref)) });
  let cursor = 0;
  const intervals = production ? production.shots.map(shot => {
    const start = cursor;
    const seconds = productionClipSeconds(job.snapshot, shot);
    cursor += seconds;
    return { start, seconds };
  }) : [{ start: 0, seconds: info.duration }];
  const frames = [];
  for (const [index, interval] of intervals.entries()) {
    for (const fraction of [0.3,0.7]) {
      const time = interval.start + interval.seconds * fraction;
      if (time >= info.duration) continue;
      const [sample, image] = await Promise.all([pixels(path,time), thumbnail(path,time)]);
      const nearest = references.map(({ ref, pixels }) => ({ id: ref.id, name: ref.name, score: frameSimilarity(sample,pixels) }))
        .sort((a,b) => b.score-a.score)[0];
      frames.push({ shot: index + 1, time, image, nearest,
        flag: !nearest ? "no-reference" as const : nearest.score < 75 ? "difference" as const : "similar" as const });
    }
  }
  return { jobId: job.id, references: refs.map(({ id,name }) => ({ id,name })), frames,
    semantic: recognitionFields[job.snapshot.dossier.category] };
}
