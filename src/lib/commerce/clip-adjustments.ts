import { parseVideoFraming, type VideoFraming } from "@/lib/video-framing";

export type Crop = { x: number; y: number };

// Keep centered framing absent so existing hashes and saved approvals still match.
export function cropFields(mode: VideoFraming["mode"], crop: unknown): { crop?: Crop } {
  if (mode !== "crop" || crop === undefined) return {};
  if (!crop || typeof crop !== "object" || !("x" in crop && "y" in crop)) throw new Error("请重新选择裁切位置");
  try {
    const { positionX: x, positionY: y } = parseVideoFraming({ mode, positionX: crop.x, positionY: crop.y });
    return x === 0.5 && y === 0.5 ? {} : { crop: { x, y } };
  } catch {
    throw new Error("裁切位置须在 0–100% 之间");
  }
}

export function clipFraming(mode: VideoFraming["mode"], crop?: Crop) {
  return parseVideoFraming({ mode, positionX: crop?.x, positionY: crop?.y });
}

export function clipStart(time: number, duration: number, seconds: number) {
  if (![time, duration, seconds].every(Number.isFinite) || time < 0 || seconds < 1 || seconds > duration) return;
  return Math.min(Math.round(time * 100), Math.floor((duration - seconds + 1e-8) * 100)) / 100;
}
