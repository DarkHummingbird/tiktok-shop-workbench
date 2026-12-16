import { buildSrt, buildVtt } from "@/lib/subtitle-export";
import type { StudioProgress } from "./studio";
import type { Shot } from "./storyboard";

export const timelineSources = {
  image: "静图",
  footage: "实拍视频",
  external: "外部视频",
  studio: "逐镜制作",
} as const;

export type TimelineSource = keyof typeof timelineSources;
export type ClipCue = { startSec: number; endSec: number; text: string };
// Count displayed names and punctuation as well as spoken words.
export function captionReadingSeconds(text: string) {
  return Array.from(text.replace(/\s/gu, "")).reduce((sum, ch) =>
    sum + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(ch) ? 1 / 5 : 1 / 14), 0);
}

// Extend new automatic subtitles only within unused time in the trimmed clip.
// Never bring back a line that was cut, or change the voice and lip-sync timing.
export function fitStudioCaptions(cues: ClipCue[], offset: number, seconds: number): ClipCue[] {
  return cues.flatMap((cue, index) => {
    const startSec = Math.max(0, cue.startSec - offset);
    const spokenEnd = cue.endSec - offset;
    if (spokenEnd <= startSec || startSec >= seconds) return [];
    const next = cues[index + 1];
    const limit = Math.min(seconds, next ? next.startSec - offset : seconds);
    const endSec = Math.min(limit, Math.max(spokenEnd, startSec + captionReadingSeconds(cue.text)));
    return endSec > startSec ? [{ ...cue, startSec, endSec }] : [];
  });
}

export type TimelineVersion = {
  id: string; shotId: string; title: string; source: TimelineSource;
  // Absent on older cuts. Do not infer intent from a filename, version title or job price.
  purpose?: "placeholder" | "still" | "simulation" | "generated";
  visionRepair?: {
    reportId: string; baseId: string; previousId?: string; instruction: string; prompt: string;
    effect: "detail" | "move" | "bridge"; axes: import("./vision-report").VisionAxis[];
  };
  assetId: string | null; sourceName: string; sourceStart: number; seconds: number;
  framing: Shot["framing"]; crop?: import("./clip-adjustments").Crop; keepAudio: boolean; voiceId: string | null; voiceName: string | null;
  captions: ClipCue[]; created: string; inputSignature?: string;
};
export type TimelineSlot = { versions: TimelineVersion[]; selected: string | null; canRollback: boolean; needsReview?: boolean; outdated?: string[] };
export type TimelineState = Record<string, TimelineSlot>;
export type TimelineCut = { clips: TimelineVersion[]; captions: ClipCue[]; retainedVersionIds?: string[] };

type ClipSource = Pick<TimelineVersion, "source" | "purpose">;

export function clipSourceLabel(clip: ClipSource) {
  if (clip.source === "image") {
    if (clip.purpose === "placeholder") return "静帧占位";
    if (clip.purpose === "still") return "正式静图";
  }
  if (clip.source === "studio") {
    if (clip.purpose === "simulation") return "模拟制作";
    if (clip.purpose === "generated") return "模型视频";
  }
  if (clip.source === "footage" || clip.source === "external") return timelineSources[clip.source];
  return "来源待核对";
}

export function cutSummary(clips: ClipSource[]) {
  const counts = new Map<string, number>();
  for (const clip of clips) {
    const label = clipSourceLabel(clip);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return {
    sample: counts.has("静帧占位") || counts.has("模拟制作"),
    text: Array.from(counts, ([label, count]) => `${count} 镜${label}`).join(" · ") || "来源待核对",
  };
}

export function timelineCaptionTrack(clips: TimelineVersion[]): ClipCue[] {
  let elapsed = 0;
  return clips.flatMap(clip => {
    const cues = clip.captions.map(cue => ({ ...cue, startSec: elapsed + cue.startSec, endSec: elapsed + cue.endSec }));
    elapsed += clip.seconds;
    return cues;
  });
}

function subtitleCues(cues: ClipCue[]) {
  return cues.map((cue, index) => ({ index: index + 1, startMs: cue.startSec * 1000, endMs: cue.endSec * 1000, text: cue.text }));
}

export function cuesToSrt(cues: ClipCue[]) {
  return buildSrt(subtitleCues(cues));
}

export function cuesToVtt(cues: ClipCue[]) {
  return buildVtt(subtitleCues(cues));
}

// Move a shot to the displayed destination index, preserving all other relative positions.
export function moveTimelineShot<T extends { id: string }>(shots: T[], fromId: string, toId: string): T[] {
  const from = shots.findIndex(item => item.id === fromId);
  const to = shots.findIndex(item => item.id === toId);
  if (from < 0 || to < 0 || from === to) return shots;
  const ordered = shots.slice();
  ordered.splice(to, 0, ...ordered.splice(from, 1));
  return ordered;
}

// The final timeupdate may arrive before ended switches the video source.
// Never display the next clip's caption over the previous clip's last frame.
export function previewCaptions(clip: Pick<TimelineVersion, "captions">, offset: number) {
  return clip.captions.filter(cue => cue.startSec <= offset && offset < cue.endSec);
}

export function previewPosition(clips: Pick<TimelineVersion, "seconds">[], position: number) {
  if (!clips.length || !Number.isFinite(position)) return;
  let start = 0;
  for (const [index, clip] of clips.entries()) {
    if (position < start + clip.seconds || index === clips.length - 1) {
      return { index, start, offset: Math.max(0, Math.min(position - start, clip.seconds)) };
    }
    start += clip.seconds;
  }
}

// Use the same preview on the studio card and in the cut. A motion clip is
// usable before lip sync, but it does not contain the simulated voice track.
export function studioClip(outputs?: StudioProgress["shots"][string]) {
  const studioStep: "sync" | "motion" = outputs?.sync ? "sync" : "motion";
  const output = outputs?.[studioStep];
  if (!output) return;
  const model = output.modelChoice;
  return {
    source: "studio" as const, studioStep, studioToken: output.token,
    keepAudio: studioStep === "sync",
    title: studioStep === "sync" ? "模拟制作版" : model
      ? (model.mode === "live" ? "" : "模拟 · ") + model.model : "模拟逐镜视频",
  };
}

export function unselectedStudioClips(shots: Pick<Shot, "id">[], timeline: TimelineState, studio: StudioProgress) {
  return shots.flatMap(({ id }) => {
    if (timeline[id]?.selected) return [];
    const clip = studioClip(studio.shots[id]);
    return clip ? [{ shotId: id, ...clip }] : [];
  });
}
