import { randomUUID } from "node:crypto";
import { continuityWarning, startInstruction } from "./continuity";
import type { Dossier } from "./compiler";
import { selectedCut } from "./preflight";
import { draftSnapshot } from "./production-store";
import { recordSkill } from "./skill-history";
import { assetPath, store } from "./store";
import type { Shot } from "./storyboard";
import type { TimelineVersion } from "./timeline";
import { timelineClipPath } from "./timeline-store";
import { frameSimilarity, pixels } from "./visual-analysis";
import { fingerprint, type VisionAxis, type VisionFinding, type VisionReport, type VisionRow } from "./vision-report";

type Frames = { first: Uint8Array; middle: Uint8Array; last: Uint8Array };
type VisionInput = {
  dossier: Dossier; product?: Uint8Array; frames?: Frames; previous?: Frames;
  index: number; count: number; shot: Shot; previousShot?: Shot; clip: TimelineVersion;
  targetShot?: string; previousClip?: TimelineVersion; actors: string[]; stale?: string;
};

// Scripted, repeatable model responses. Evidence availability is real. All
// semantic defects are test cases, never conclusions derived from RGB scores.
export function mockVision(input: VisionInput): VisionFinding[] {
  const { dossier, shot, index, count, previousShot, previousClip, clip } = input;
  const actor = input.actors.filter(Boolean).join("、") || "画面中的人物";
  const previousNote = previousClip && previousShot?.observations?.[previousClip.id]?.state;
  const start = shot.handoff ? startInstruction(shot.handoff) : previousNote || previousShot?.plannedEnd || previousShot?.direction;
  const focus = { clothing: "领口、版型与面料颜色", food: "包装正面、规格与标签", general: "轮廓、部件与包装标识" }[dossier.category];
  const cases: Record<VisionAxis, [number, string, string]> = {
    product: [0, `商品的${focus}与对照图可能不一致。`,
      `以「${dossier.name}」原图为准，保持${focus}。仅展示有依据的可见面，不改商标和文字。`],
    action: [Math.min(1, count - 1), "人物动作中段可能跳步，手与物品的接触点发生变化。",
      `${actor}按原定动作完成一次完整操作，明确起手、接触、结束，保持持物手和视线方向。${shot.plannedEnd ? "结束时" + shot.plannedEnd : ""}`],
    story: [Math.min(2, count - 1), "道具状态或人物站位可能与上一镜结尾不符。",
      `承接上镜「${(start || "按前一镜结尾确认物品位置").slice(0, 180)}」。保留人物站位与道具归属，补齐未完成动作，已完成的动作不再重复。`],
  };
  return (["product", "action", "story"] as const).map((axis): VisionFinding => {
    if (axis === "story" && !index) return { axis, status: "skip", message: "开场镜头，无前镜。" };
    if (!input.frames || (axis === "story" && !input.previous))
      return { axis, status: "unknown", message: "缺少可读选版帧，请检查文件或重新选版。" };
    if (axis === "product" && !input.product)
      return { axis, status: "unknown", message: "商品原图不可读，请补齐对应商品的参考图。" };
    if (axis === "story" && input.stale) return { axis, status: "unknown", message: input.stale };
    const [target, message, suggestion] = cases[axis];
    const repair = clip.visionRepair;
    if (repair?.axes.includes(axis) && (axis !== "story" || repair.previousId === previousClip?.id))
      return { axis, status: "recheck", message: "已换用该项返工候选，请人工确认修改效果。", suggestion: repair.instruction };
    const simulated = input.targetShot ? input.targetShot === shot.id : index === target;
    if (simulated || (axis === "story" && repair?.axes.includes("story") && repair.previousId !== previousClip?.id))
      return { axis, status: "issue", message, suggestion };
    return { axis, status: "clear", message: "模拟回包未提示此项问题。" };
  });
}

export function visionInputs(project: string, revision: number, versions: unknown) {
  const cut = selectedCut(project, revision, versions);
  const { dossier, bindings } = draftSnapshot(cut.draft);
  return { ...cut, dossier, bindings, fingerprint: fingerprint(cut.draft, cut.clips, dossier) };
}

async function framesOf(project: string, clip: TimelineVersion) {
  const path = timelineClipPath(project, clip.id);
  try {
    const [first, middle, last] = await Promise.all([pixels(path), pixels(path, clip.seconds / 2), pixels(path, "last")]);
    return { first, middle, last };
  } catch { return undefined; }
}

export async function runVisionReview(project: string, revision: number, versions: unknown, targetShot?: string) {
  const input = visionInputs(project, revision, versions);
  const { draft, dossier, clips, bindings } = input;
  if (targetShot && !draft.shots.some(shot => shot.id === targetShot)) throw new Error("指定的演练镜头不属于此项目");
  const products = bindings.filter(asset => asset.role === "product" && asset.skuId === dossier.id);
  const samples = new Map<string, Uint8Array | undefined>();
  const rows: VisionRow[] = [];
  let previous: Frames | undefined;
  let start = 0;
  for (const [index, clip] of clips.entries()) {
    const shot = draft.shots[index], previousShot = draft.shots[index-1], previousClip = clips[index-1];
    const productRef = products.find(item => item.id === clip.assetId) ??
      products.find(item => item.id === shot.assetId) ?? products[0];
    if (productRef && !samples.has(productRef.id)) {
      samples.set(productRef.id, await pixels(assetPath(productRef)).catch(() => undefined));
    }
    const product = productRef && samples.get(productRef.id);
    const frames = await framesOf(project, clip);
    const measurements = frames && {
      productId: product && productRef.id,
      productDifference: product && 100 - frameSimilarity(product, frames.middle),
      movement: 100 - Math.min(frameSimilarity(frames.first, frames.middle), frameSimilarity(frames.middle, frames.last)),
      transition: previous && 100 - frameSimilarity(previous.last, frames.first),
    };
    const actors = draft.studio?.cast.map(item => item.name) ??
      [draft.inputs.actorA, draft.inputs.actorB, draft.inputs.lead, draft.inputs.opponent, draft.inputs.presenter];
    const checks = mockVision({ targetShot, dossier, product, frames, previous, index, count: clips.length,
      shot, previousShot, clip, previousClip, actors,
      stale: continuityWarning(previousShot, shot, previousClip?.id) });
    rows.push({ shotId: shot.id, versionId: clip.id, title: clip.title, seconds: clip.seconds,
      measurements, direction: shot.direction, end: shot.plannedEnd, start, readable: Boolean(frames), checks });
    previous = frames;
    start += clip.seconds;
  }
  const report: VisionReport = {
    id: randomUUID(), created: Date.now(), draftId: project, revision, fingerprint: input.fingerprint,
    targetShot, mode: "fixture", model: "shop-vision-mock-v1", sku: dossier.sku,
    facts: dossier.facts, guardrails: dossier.guardrails, rows,
  };
  const db = store();
  return db.transaction(() => {
    if (input.fingerprint !== visionInputs(project, revision, versions).fingerprint) throw new Error("商品资料已修改，请重新质检");
    db.prepare("INSERT INTO vision_reviews (id,project,fingerprint,payload) VALUES (?,?,?,?)")
      .run(report.id, project, report.fingerprint, JSON.stringify(report));
    const issues = rows.flatMap(row => row.checks).filter(check => check.status === "issue" || check.status === "unknown");
    recordSkill(project, { id: "vision.inspect", version: 1 }, issues.length ? "需补充" : "成功",
      `模拟视觉质检 · ${rows.length} 镜 · ${issues.length} 项提醒 · ${report.id.slice(0,8)}`);
    return report;
  }).immediate();
}
