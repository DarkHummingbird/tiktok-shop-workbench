import type { MediaChoice } from "./media-catalog";

export const imageKinds = { main: "商品主图", scene: "场景参考图" } as const;
export const imageStyles = { neutral: "简洁中性", warm: "暖色桌面", cool: "冷色陈列" } as const;
export const imageLayouts = { standard: "标准", close: "放大商品" } as const;

export type ImageKind = keyof typeof imageKinds;
export type ImageStyle = keyof typeof imageStyles;
export type ImageLayout = keyof typeof imageLayouts;
export type ProductImage = {
  id: string; skuId: string; sourceId: string; parentId: string | null;
  kind: ImageKind; planSlot?: string | null; style: ImageStyle; layout: ImageLayout; brief: string; prompt: string;
  modelChoice?: MediaChoice;
  review: "pending" | "approved" | "rejected"; note: string; assetId: string | null; created: number;
};

export type VideoImageSeed = { skuId: string; refs: string[] };
