import { productRules } from "./product-rules";
import { categories, formats, isClipAsset, type Account, type Asset, type Dossier, type Format } from "./compiler";
import { analyzeComments } from "./operations";
import { seedScript, seedStoryboard, type NewProduction } from "./storyboard";

// An explicit empty selection means that the operator unchecked the default.
export function plannerSelection(available: Asset[], skuId: string, selection?: string[]) {
  const products = available.filter(item => item.skuId === skuId && item.role === "product");
  const requested = selection ?? (products.length === 1 ? [products[0].id] : []);
  const chosen = available.filter(item => requested.includes(item.id) && (!item.skuId || item.skuId === skuId));
  return { products, chosen, refs: chosen.map(item => item.id) };
}

export const assetTags = {
  front: "正面／包装正面",
  back: "背面／标签",
  detail: "材质／细节",
  use: "使用／试穿",
  scale: "尺寸／比例",
  host: "达人／角色",
  location: "拍摄场景",
} as const;
export type AssetTag = keyof typeof assetTags;

export type CreativeEvidence = {
  angle: string;
  commentTopic: string;
  quotes: string[];
  referenceName?: string;
  cuts?: string[];
  skuFacts: string;
  sourcedClaim: string;
};

const profiles = {
  clothing: { problem: "确认版型和上身效果", demo: "用正面、侧面和细节展示真实版型", detail: "面料、缝线或尺码标签", topic: "试穿与搭配" },
  food: { problem: "看清配料和实际份量", demo: "展示真实包装、标签和实物", detail: "实物分量或包装标签", topic: "包装与食用" },
  general: { problem: "确认尺寸和实际使用步骤", demo: "用实物演示安装或使用，保留尺寸参照", detail: "关键部件或尺寸对照", topic: "功能演示" },
};

export function referenceBeats(cuts: number[], duration: number) {
  const boundaries = [0, ...[...new Set(cuts.filter(t => Number.isFinite(t) && t > 0 && t < duration))].sort((a,b) => a-b), duration];
  return boundaries.slice(0, -1).map((start, i) => ({
    start, end: boundaries[i + 1], length: boundaries[i + 1] - start,
  }));
}

export function creativeDrafts(input: {
  account: Account; dossier: Dossier; assets: Asset[]; comments: string; cuts: number[];
  angle: string;
}) {
  const { account, dossier, assets, comments, cuts } = input;
  const pacing = assets.find(item => item.role === "pacing");
  const topic = analyzeComments(comments).topics[0];
  const category = { ...profiles[dossier.category], demo: productRules(dossier).demo };
  const angle = input.angle || topic?.hook || account.profile?.strategy || category.problem;
  const evidence: CreativeEvidence = {
    angle, commentTopic: topic?.name ?? "", quotes: topic?.examples.map(line => line.slice(0, 500)) ?? [],
    skuFacts: dossier.facts, sourcedClaim: dossier.evidence ? dossier.claims : "",
    ...(pacing && { referenceName: pacing.name,
      cuts: referenceBeats(cuts, pacing.duration ?? 15).slice(0, 12).map(beat => `${beat.start.toFixed(2)}–${beat.end.toFixed(2)} 秒`) }),
  };
  const interval = (index: number) => evidence.cuts?.[index] ?? "人工核对参考片并记录画面节奏";
  const host = account.profile?.presenter || "本账号出镜人";
  const presenterRefs = account.profile?.presenterAssetId
    ? [...assets].sort((a,b) => Number(b.id === account.profile?.presenterAssetId) - Number(a.id === account.profile?.presenterAssetId))
    : assets;
  const ideas = [
    { format: "ugc", name: "实拍演示", inputs: { presenter: host, problem: angle, demo: category.demo, cta: "查看商品详情" } },
    { format: "drama", name: "场景短剧", inputs: { lead: "主角遇到真实购买疑问", opponent: angle,
      setting: `${category.topic}场景，保持角色、道具与商品连续`, resolution: category.demo } },
    pacing ? { format: "remake", name: "参考结构复刻", inputs: {
      opening: interval(0), middle: interval(1), ending: evidence.cuts?.at(-1) ?? interval(2),
      rewrite: `自己的实物素材和台词，突出${category.detail}`,
    } } : { format: "skit", name: "双人趣味对话", inputs: {
      actorA: host, actorB: "带着购买疑问的顾客", setup: angle, punchline: `用${category.detail}回答疑问`,
    } },
  ] as { format: Format; name: string; inputs: Record<string,string> }[];
  return ideas.map(({ format, name, inputs }): Omit<NewProduction, "id"> => {
    const allowed = presenterRefs.filter(asset => format === "remake" || asset.role !== "pacing");
    const script = seedScript(format, inputs, { ...dossier, claims: evidence.sourcedClaim }, account.language)
      .map(beat => ({ ...beat, action: beat.action.slice(0,600), lineA: beat.lineA.slice(0,1400), lineB: beat.lineB.slice(0,600) }));
    const wanted = ({ ugc: ["host", "use", "front"], drama: ["location", "host", "use", "front"],
      skit: ["host", "host", "detail"], remake: ["front", "use", "detail"] } satisfies Record<Format, AssetTag[]>)[format];
    const shots = seedStoryboard({ format, inputs, script }, allowed, account.profile?.seconds).map(shot => {
      const match = allowed.find(asset => asset.tag === wanted[shot.beat] && asset.role !== "pacing" && asset.role !== "voiceover"
        && (!isClipAsset(asset.role) || (asset.duration ?? 0) >= shot.seconds));
      return match ? { ...shot, assetId: match.id, refs: [...new Set([match.id, ...shot.refs])],
        direction: `${shot.direction} · 素材建议：${assetTags[match.tag!]}`.slice(0,600) } : shot;
    });
    return { accountId: account.id, skuId: dossier.id, title: `${dossier.name.slice(0,100)} · ${name}`, format, inputs, script, shots,
      refs: allowed.map(asset => asset.id), creative: { ...evidence, angle: `${formats[format].label} · ${angle}`, code: name } };
  });
}

export function categoryBrief(dossier: Dossier) {
  const profile = profiles[dossier.category];
  return { category: categories[dossier.category].label, proof: dossier.evidence || "待补商品事实依据",
    shots: [profile.problem, profile.detail, productRules(dossier).demo] };
}
