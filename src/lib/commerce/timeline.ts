import type { Shot } from "./storyboard";

export const timelineSources = {
  image: "静帧占位",
  footage: "实拍视频",
  external: "外部视频",
  studio: "模拟制作",
} as const;

export type TimelineSource = keyof typeof timelineSources;
export type ClipCue = { startSec: number; endSec: number; text: string };
export type TimelineVersion = {
  id: string; shotId: string; title: string; source: TimelineSource;
  assetId: string | null; sourceName: string; sourceStart: number; seconds: number;
  framing: Shot["framing"]; keepAudio: boolean; voiceId: string | null; voiceName: string | null;
  captions: ClipCue[]; created: string; inputSignature?: string;
};
export type TimelineSlot = { versions: TimelineVersion[]; selected: string | null; canRollback: boolean; needsReview?: boolean; outdated?: string[] };
export type TimelineState = Record<string, TimelineSlot>;
export type TimelineCut = { clips: TimelineVersion[]; captions: ClipCue[]; retainedVersionIds?: string[] };

export function timelineCaptionTrack(clips: TimelineVersion[]): ClipCue[] {
  let elapsed = 0;
  return clips.flatMap(clip => {
    const cues = clip.captions.map(cue => ({ ...cue, startSec: elapsed + cue.startSec, endSec: elapsed + cue.endSec }));
    elapsed += clip.seconds;
    return cues;
  });
}

export function cuesToSrt(cues: ClipCue[]) {
  const stamp = (seconds: number) => new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23).replace(".", ",");
  return cues.map((cue, index) =>
    `${index + 1}\n${stamp(cue.startSec)} --> ${stamp(cue.endSec)}\n${cue.text}\n`).join("\n");
}
