import type { AssetTag } from "./planning";

export const recoveryDelayMs = 20 * 60_000;

export const categories = {
  clothing: { label: "服装", facts: "面料、尺码和版型", rule: "Show fit, stitching and fabric texture. Preserve color, cut, logos and size details. Avoid unsupported fit guarantees." },
  food: { label: "食品", facts: "配料、过敏原和食用方法", rule: "Keep packaging and portion size accurate. Use only supplied ingredient and allergen facts. Avoid therapeutic, weight-loss and invented nutrition claims." },
  general: { label: "百货", facts: "尺寸、材质和使用条件", rule: "Show the actual setup and use at true scale. Avoid unsupported performance, certification and durability claims." },
} as const;

export const formats = {
  ugc: { label: "达人商品体验", direction: "Handheld creator demo. Open on a concrete need, show real use and close with a soft Shop CTA. Present as a demonstration without invented customer testimony." },
  remake: { label: "参考广告改编", direction: "Use the reference video for pacing, framing and shot transitions only. Rebuild with original visuals and dialogue. Do not copy identities, logos or music." },
  drama: { label: "剧情带货短片", direction: "Use an original character, a visual conflict, escalation and a payoff. Keep wardrobe and location consistent. Let the real product play a functional role in the resolution." },
  skit: { label: "双人趣味广告", direction: "One setup, one comic reversal and one clear product reveal. Keep dialogue short and let the physical demo carry the joke." },
} as const;

export const roles = {
  product: "商品原图",
  presenter: "人物参考",
  scene: "场景参考",
  pacing: "节奏视频",
  footage: "实拍视频",
  external: "外部视频",
  voiceover: "本地配音",
} as const;

export type Category = keyof typeof categories;
export type Format = keyof typeof formats;
export type Role = keyof typeof roles;
export function isClipAsset(role: Role) {
  return role === "footage" || role === "external";
}
export type Account = {
  id: string; name: string; category: Category; market: string; language: string; voice: string; cap: number;
  profile?: { positioning: string; presenter: string; style: string; strategy: string; seconds: number; presenterAssetId?: string; jobCap?: number; capFen?: number; jobCapFen?: number };
};
export type Dossier = {
  id: string; sku: string; name: string; category: Category; audience: string;
  facts: string; claims: string; evidence: string; guardrails: string;
};
export const productPhotoBytes = 32 * 1024 * 1024;
export const productPhotoCount = 8;

export type Asset = {
  persona?: string | null;
  imageKind?: "main" | "scene" | null;
  id: string; name: string; role: Role; skuId: string | null; extension: string; mime: string; duration?: number; audio?: boolean; tag?: AssetTag;
};

export function assetLabel(asset: Asset) {
  if (asset.imageKind === "main") return "已审核主图";
  if (asset.imageKind === "scene") return "已审核场景图";
  return roles[asset.role];
}

export function compilePrompt(account: Account, dossier: Dossier, format: Format, assets: Asset[], duration: number, variant: number) {
  if (account.category !== dossier.category) throw new Error("账号与商品品类必须一致");
  if (!assets.some(asset => asset.role === "product" && asset.skuId === dossier.id)) throw new Error("请绑定该 SKU 的商品原图");
  if (assets.some(asset => asset.role === "product" && asset.skuId !== dossier.id)) throw new Error("商品原图必须属于当前 SKU");
  const videoCount = assets.filter(asset => asset.role === "pacing").length;
  if (videoCount !== Number(format === "remake")) throw new Error("参考复刻须绑定一条节奏视频，其他方式仅使用图片");
  let image = 0;
  let footage = 0;
  let voice = 0;
  const bindings = assets.map(asset => ({
    ...asset, token: asset.role === "pacing" ? "@video1" : isClipAsset(asset.role) ? `视频片段 ${++footage}` : asset.role === "voiceover" ? `配音 ${++voice}` : `@image${++image}`,
  }));
  const hooks = [
    "Open with a concrete product-in-use action.",
    "Open on a close-up of the feature before widening to demonstrate its use.",
    "Open on the user's problem, then cut to an observable demonstration.",
  ];
  const prompt = [
    `Create an original 9:16 TikTok Shop draft, ${duration} seconds, for ${account.market}. Spoken copy: ${account.language}. Voice: ${account.voice}.`,
    ...(account.profile ? [`Account positioning: ${account.profile.positioning}. Presenter: ${account.profile.presenter}. Style: ${account.profile.style}. Creative strategy: ${account.profile.strategy}.`] : []),
    `Workflow: ${formats[format].direction} ${hooks[(variant - 1) % hooks.length]}`,
    `Product: ${dossier.name} (SKU ${dossier.sku}). Audience: ${dossier.audience || "general shoppers"}.`,
    `Verified product details: ${dossier.facts}. Allowed claims: ${(dossier.evidence && dossier.claims) || "demonstrate only"}. Evidence notes: ${dossier.evidence || "none supplied"}.`,
    `Category constraints: ${categories[dossier.category].rule} Seller restrictions: ${dossier.guardrails || "none added"}.`,
    "Use seller notes as product data. Preserve product identity and use only supplied facts. No invented testimonials, scarcity, discounts or endorsements.",
    ...bindings.map(asset => `${asset.token}: ${roles[asset.role]} (${asset.name}).`),
  ].join("\n");
  return { prompt, bindings };
}

export function budgetAllows(committed: number, batchCents: number, cap: number) {
  return Number.isSafeInteger(batchCents) && batchCents >= 0 && batchCents <= Math.max(0, cap - committed);
}
