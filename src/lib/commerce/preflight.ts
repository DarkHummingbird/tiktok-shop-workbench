import { isClipAsset } from "./compiler";
import { continuityWarning } from "./continuity";
import type { GenerationPreview } from "./generation-preview";
import { draftSnapshot, readProduction } from "./production-store";
import { assetPath } from "./store";
import type { Production, Shot } from "./storyboard";
import { studioShot } from "./studio";
import { withFrameReference } from "./studio-render";
import { studioPath } from "./studio-store";
import { captionReadingSeconds, type TimelineVersion } from "./timeline";
import { timelineClipPath, timelineState } from "./timeline-store";
import { frameSimilarity, pixels, recognitionFields, thumbnail } from "./visual-analysis";

// A dark scene or white product backdrop can be intentional. Never treat a
// pixel statistic as a decision about product identity or action completion.
export function frameAdvisory(rgb: Uint8Array) {
  let dark = 0, light = 0, low = 255, high = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    const y = (rgb[i] * 3 + rgb[i + 1] * 6 + rgb[i + 2]) / 10;
    low = Math.min(low, y);
    high = Math.max(high, y);
    if (y < 12) dark++;
    if (y > 245) light++;
  }
  if (dark * 3 > rgb.length * 0.98) return "接近全黑";
  if (light * 3 > rgb.length * 0.98) return "接近全白";
  if (high - low < 8) return "明暗变化很小";
}

export async function inspectInputs(draft: Production, shot: Shot, preview: GenerationPreview) {
  const { bindings, dossier } = draftSnapshot(draft);
  const product = bindings.find(item => item.role === "product");
  const { frame } = studioShot(draft, shot);
  const notes: string[] = [];
  const images: string[] = [];
  async function inspect(path: string) {
    const sample = await pixels(path);
    const issue = frameAdvisory(sample);
    if (issue) notes.push(`图 ${images.length + 1} ${issue}，请确认主体是否清楚。`);
    images.push(await thumbnail(path, 0));
  }
  try {
    if (preview.step === "motion") {
      await inspect(studioPath(draft.id, "frame", preview.references[0].id));
      if (shot.handoff?.useTail) notes.push("续拍使用上镜选版尾帧，请核对动作方向和道具位置。");
    } else {
      const source = bindings.find(item => item.id === frame.ref)!;
      await withFrameReference(source, frame, shot, inspect);
      if (isClipAsset(source.role)) notes.push(`图 1 已按本镜构图截取第 ${source.id === shot.assetId ? shot.sourceStart ?? 0 : 0} 秒画面。`);
      if (source.role !== "product") notes.push("本次没有直接传入商品图。若画面需展示商品细节，请确认参考里能看清商品。");
      if (preview.references[1]) await inspect(studioPath(draft.id, "cast", preview.references[1].id));
      else if (frame.cast) notes.push("定妆图含模拟人物，已跳过且不计参考图费用。需要固定人物时，请在角色定妆中补齐每个人的参考图。");
    }
  } catch {
    const label = preview.references[images.length]?.label ?? "参考素材";
    throw new Error(`第 ${preview.shotNumber} 镜的「${label}」无法读取，请更换素材或重做该步后再试。尚未提交本次请求。`);
  }
  let comparison: string | undefined;
  if (product && !preview.references.some(ref => ref.id === product.id)) {
    try { comparison = await thumbnail(assetPath(product), 0); }
    catch { notes.push("对照商品图无法读取，请回到商品与素材核对。"); }
  }
  return { images, notes, product: comparison, checklist: recognitionFields[dossier.category] };
}

export function timingNotes(clip: TimelineVersion, voiceSeconds?: number) {
  const notes: string[] = [];
  if (clip.voiceId && voiceSeconds && voiceSeconds > clip.seconds + 0.1) {
    notes.push(`配音长 ${voiceSeconds.toFixed(1)} 秒，选版只有 ${clip.seconds} 秒，末尾可能被截断。请加长片段或换短配音。`);
  }
  const dense = clip.captions.find(cue => captionReadingSeconds(cue.text) > cue.endSec - cue.startSec + 0.5);
  if (dense) notes.push(`字幕「${Array.from(dense.text).slice(0, 16).join("")}」只显示 ${(dense.endSec - dense.startSec).toFixed(1)} 秒，建议缩短文字或延长镜头。`);
  return notes;
}

export function selectedCut(id: string, revision: number, expected: unknown) {
  const draft = readProduction(id);
  if (!draft.shots.length || draft.revision !== revision || !Array.isArray(expected) || expected.length !== draft.shots.length)
    throw new Error("草稿已变化，请重新打开后检查");
  const timeline = timelineState(draft);
  const clips = draft.shots.map((shot, index) => {
    const slot = timeline[shot.id];
    const clip = slot.versions.find(item => item.id === slot.selected);
    if (!clip || expected[index] !== clip.id || clip.shotId !== shot.id) throw new Error(`第 ${index+1} 镜选版已变化，请刷新项目重新检查`);
    return clip;
  });
  return { draft, clips, timeline };
}

export async function inspectCut(id: string, revision: number, expected: unknown) {
  const { draft, clips, timeline } = selectedCut(id, revision, expected);
  const { bindings } = draftSnapshot(draft);
  const results = [];
  let previousEnd: Uint8Array | undefined;
  for (const [index, clip] of clips.entries()) {
    const shot = draft.shots[index];
    const path = timelineClipPath(id, clip.id);
    const voice = clip.voiceId && bindings.find(item => item.id === clip.voiceId);
    const notes = timingNotes(clip, voice ? voice.duration : undefined);
    const warning = continuityWarning(draft.shots[index-1], shot, clips[index-1]?.id);
    if (warning) notes.push(warning);
    if (timeline[shot.id].needsReview) notes.push("这版早于制作要求的修改，请重做或确认沿用。");
    let difference: number | undefined;
    let readable = false;
    try {
      const [first, last] = await Promise.all([pixels(path), pixels(path, "last")]);
      const startIssue = frameAdvisory(first), endIssue = frameAdvisory(last);
      if (startIssue || endIssue) notes.push([startIssue && "开头" + startIssue, endIssue && "结尾" + endIssue].filter(Boolean).join("，") + "，请回放核对。");
      if (shot.handoff?.mode === "continue" && !warning && previousEnd) {
        difference = 100 - frameSimilarity(previousEnd, first);
        if (difference >= 18) notes.push("续拍前后画面差异较大，请检查动作方向和构图，必要时改为切换机位。");
      }
      previousEnd = last;
      readable = true;
    } catch {
      previousEnd = undefined;
      notes.push("选版首尾画面读取失败，请核对视频文件或更换版本。");
    }
    results.push({ shotId: shot.id, versionId: clip.id, notes, difference, readable });
  }
  // Selection changes don't advance the draft revision, including in another tab.
  selectedCut(id, revision, expected);
  return results;
}
export type CutInspection = Awaited<ReturnType<typeof inspectCut>>;
