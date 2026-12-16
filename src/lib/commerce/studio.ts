import { followCamera, motions } from "./camera";
import { cuesToSrt } from "./timeline";
import type { MediaChoice } from "./media-catalog";
import { shotLines, speakerNames, type Production, type Shot } from "./storyboard";

export const studioSteps = {
  cast: { label: "角色定妆", extension: "png", mime: "image/png" },
  frame: { label: "首帧", extension: "png", mime: "image/png" },
  motion: { label: "逐镜视频", extension: "mp4", mime: "video/mp4" },
  voice: { label: "配音", extension: "wav", mime: "audio/wav" },
  sync: { label: "口型", extension: "mp4", mime: "video/mp4" },
} as const;
export type StudioStep = keyof typeof studioSteps;
export const palettes = { fern: "0x395b4b", teal: "0x265e68", clay: "0x8f5148", slate: "0x484a68" } as const;
export { motions } from "./camera";
export const voices = { warm: "低音节拍", bright: "高音节拍", gentle: "柔和节拍" } as const;

export type CastLook = { name: string; notes: string; ref: string; palette: keyof typeof palettes };
export type StudioShot = {
  frame: { ref: string; notes: string; cast: boolean; framing: Shot["framing"] };
  motion: { auto?: boolean; move: keyof typeof motions; notes: string };
  voice: { lineA: string; lineB: string; tone: keyof typeof voices; speed: number };
  sync: { offset: number; strength: "subtle" | "clear"; anchor: "left" | "right" };
};
export type StudioConfig = { cast: CastLook[]; shots: Record<string, StudioShot> };
export type StageOutput = { token: string; modelChoice?: MediaChoice };
export type StudioProgress = { cast?: StageOutput; shots: Record<string, Partial<Record<Exclude<StudioStep, "cast">, StageOutput>>> };
export type StudioCut = { clips: { id: string; token: string }[]; captions: string };

export function defaultStudio(draft: Production, presenterRefs: string[]): StudioConfig {
  const names = speakerNames(draft.format, draft.inputs);
  return {
    cast: names.map((name, index) => ({ name: name.slice(0, 80), notes: "",
      ref: presenterRefs[index] ?? "", palette: index === 0 ? "fern" : "clay" })),
    shots: {},
  };
}

export function studioShot(draft: Production, shot: Shot): StudioShot {
  const saved = draft.studio?.shots[shot.id];
  if (saved && !saved.motion.auto) return saved;
  if (saved) return { ...saved, motion: { ...saved.motion, move: followCamera(shot.direction, saved.motion.notes) } };
  return {
    frame: { ref: shot.assetId, notes: shot.direction, cast: true, framing: shot.framing },
    motion: { auto: true, move: followCamera(shot.direction), notes: "" },
    voice: { ...shotLines(shot, draft.script), tone: "warm", speed: 1 },
    sync: { offset: 0, strength: "clear", anchor: "right" },
  };
}

export function voiceCues(settings: StudioShot["voice"], seconds: number) {
  const entries = [settings.lineA, settings.lineB].map((line, role) => ({ line: line.trim(), role })).filter(item => item.line);
  return entries.map(({ line, role }, index) => {
    const window = seconds / entries.length;
    const start = index * window + Math.min(0.12, window / 5);
    const tick = 0.23 / settings.speed;
    const pulses = Math.max(1, Math.min(35, [...line.replace(/\s/g, "")].length, Math.floor((window - (start - index * window)) / tick)));
    return { line, role, start, end: Math.min((index + 1) * window, start + pulses * tick), tick };
  });
}

export function studioCues(draft: Production) {
  let total = 0;
  const captions: { startSec: number; endSec: number; text: string }[] = [];
  for (const shot of draft.shots) {
    for (const cue of voiceCues(studioShot(draft, shot).voice, shot.seconds)) {
      const role = draft.studio?.cast[cue.role]?.name;
      const text = (role ? `${role} · ${cue.line}` : cue.line).replace(/[<>]/g, "").replace(/\n\s*\n/g, "\n");
      captions.push({ startSec: total + cue.start, endSec: total + cue.end, text });
    }
    total += shot.seconds;
  }
  return captions;
}

export function studioSrt(draft: Production) {
  return cuesToSrt(studioCues(draft));
}
