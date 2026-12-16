import { directorStart } from "./director-plan";
import { startInstruction } from "./continuity";
import type { MediaChoice } from "./media-catalog";
import type { Asset, Dossier } from "./compiler";
import { motions, studioShot } from "./studio";
import type { Production, Shot } from "./storyboard";

export const promptVersion = "shop-shot-1";

// The production brief can include dialogue and planning references. Only the
// image and motion instructions below cross the respective provider boundary.
export function hasCastPhotos(draft: Production) {
  const cast = draft.studio?.cast;
  return Boolean(cast?.length && cast.every(person => person.ref));
}

export function shotPrompts(draft: Production, shot: Shot, dossier: Dossier, assets: Asset[], model?: MediaChoice, vendorFrame = Boolean(model)) {
  const { frame, motion } = studioShot(draft, shot);
  // A cast sheet is one image. A missing person turns part of it into a
  // simulated avatar. Keep such sheets inside the local demonstration only.
  const useCast = frame.cast && (!vendorFrame || hasCastPhotos(draft));
  const source = assets.find(item => item.id === frame.ref);
  if (!source) throw new Error("请重新选择本镜首帧的参考素材");
  const product = [
    "商品出现时，保持" + dossier.name + "的实际外观、比例和原有包装标识。",
    dossier.facts && "已核实资料：" + dossier.facts,
    dossier.guardrails && "商品限制：" + dossier.guardrails,
    "不添加未提供的功能、促销或包装细节。",
  ].filter(Boolean).join("\n");
  const action = shot.direction.trim();
  const camera = motion.notes.trim();
  const extra = frame.notes.trim();
  const image = [
    "生成竖屏 9:16 的单张起始画面，呈现动作发生前的状态。",
    source.role === "product" ? "图 1 决定商品外观。" : "图 1 提供画面构图和主体参考。",
    useCast && "图 2 仅用于人物定妆，不改变商品。",
    product, ...directorStart(draft,shot), shot.handoff && startInstruction(shot.handoff), "镜头意图：" + action,
    extra && extra !== action && "首帧要求：" + extra,
  ].filter(Boolean).join("\n");
  const seedance = model?.provider === "doubao" && model.model.startsWith("doubao-seedance-2-");
  const movement = [motions[motion.move], camera !== action && camera !== motions[motion.move] && camera].filter(Boolean).join("。");
  const start = shot.handoff ? startInstruction(shot.handoff) : directorStart(draft,shot)[0] || "保持人物、商品与场景的相对位置。";
  const event = [start, "画面动作：" + action, shot.plannedEnd && "结束时：" + shot.plannedEnd].filter(Boolean).join("\n");
  // Use only the attached first frame. Timing is configured by the adapter,
  // without inventing per-event timecodes or extra image references.
  const video = seedance
    ? ["【参考素材职责】首帧确定起始构图与主体外观。", "【事件脚本】" + event,
       "【摄影】" + movement, "【保持一致】" + product].join("\n")
    : ["从所附首帧开始。", event, "运镜：" + movement, product].join("\n");
  return { image, video, source, useCast };
}
