import { estimateDurationSec } from "@/lib/script-import";

// Preserve punctuation, decimals, and all lines (ClipForge's automatic splitter
// drops punctuation and caps the output at 40 shots). Never change Shop's beats.
export function planNarration(text: string, count: number) {
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const pieces = lines.length === 1
    ? lines[0].split(/(?<=[。！？!?])|(?<=\.)\s+/u).map(s => s.trim()).filter(Boolean)
    : lines;
  return Array.from({ length: count }, (_, i) => {
    const start = pieces.length <= count ? i : Math.floor(i * pieces.length / count);
    const end = pieces.length <= count ? i + 1 : Math.floor((i + 1) * pieces.length / count);
    const line = pieces.slice(start, end).join(" ");
    return { line, seconds: line ? estimateDurationSec(line) : 0 };
  });
}
