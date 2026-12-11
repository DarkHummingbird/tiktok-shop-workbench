import { existsSync } from "node:fs";
import { probeMedia } from "@/lib/media-probe";
import { jobPath, type Job, type Snapshot } from "./store";
import { productionClip, productionClipSeconds } from "./production-render";
import { studioCues } from "./studio";
import { timelineCues, type Production } from "./storyboard";

export async function checkDelivery(job: Job) {
  const production = job.snapshot.production;
  if (!production || !["review", "approved", "rejected"].includes(job.status)) throw new Error("请先合成一条成片");
  const snapshot: Snapshot & { production: Production } = { ...job.snapshot, production };
  const expected = production.shots.reduce((total, shot) => total + productionClipSeconds(snapshot, shot), 0);
  const video = await probeMedia(jobPath(job.id));
  const captions = snapshot.timelineCut?.captions ?? (snapshot.studioCut ? studioCues(production) :
    timelineCues(production.format, production.inputs, production.script, production.shots));
  const missing = production.shots.flatMap((shot, index) => existsSync(productionClip(snapshot, shot)) ? [] : [index + 1]);
  return [
    { name: "画幅", pass: video.width === 1080 && video.height === 1920, detail: `${video.width} × ${video.height}` },
    { name: "成片时长", pass: Math.abs(expected - video.duration) <= 0.1, detail: `预计 ${expected} 秒，实测 ${video.duration.toFixed(2)} 秒` },
    { name: "镜头文件", pass: !missing.length, detail: missing.length ? `缺少镜头 ${missing.join("、")}` : `${production.shots.length} 镜均可定位` },
    { name: "字幕区间", pass: captions.every((cue, i) => cue.endSec <= expected + 0.001 && cue.startSec >= 0 &&
      cue.startSec >= (captions[i-1]?.endSec ?? 0) - 0.001 && cue.endSec > cue.startSec), detail: `${captions.length} 段字幕` },
    { name: "音轨", pass: production.renderVersion !== 2 || video.hasAudio, detail: video.hasAudio ? "有音轨，内容须试听" : "无音轨" },
  ];
}
