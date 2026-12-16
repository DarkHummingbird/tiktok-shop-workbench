import { qwenMultimodal } from "./ai-catalog";
import type { CostEstimate } from "./cost-estimate";

// Ark Beijing model-list and online inference prices, checked 2026-12-16.
// No video input: Shop sends a single first frame. Keep the editor's 15 s limit.
const seedream = ["doubao-seedream-5-0-flash-260915", "doubao-seedream-4-0-260415",
  "doubao-seedream-5-0-pro-260628", "doubao-seedream-5-5-261028"] as const;
const seedanceRates = {
  "doubao-seedance-2-0-mini-260615": [23],
  "doubao-seedance-2-0-fast-260128": [37],
  "doubao-seedance-2-0-260128": [46, 51, 26],
  "doubao-seedance-2-5-flash-261115": [46],
  "doubao-seedance-2-5-260628": [70, 77, 31],
} as const;
const seedance = Object.keys(seedanceRates) as (keyof typeof seedanceRates)[];
export function seedanceRate(model: string, resolution: VideoResolution) {
  const rates = seedanceRates[model as keyof typeof seedanceRates];
  const rate = rates?.[resolution === "4K" ? 2 : resolution === "1080p" ? 1 : 0];
  if (!rate) throw new Error("该视频型号或清晰度暂无报价");
  return rate;
}

export const mediaModels = {
  qwen: {
    name: "阿里云百炼",
    vision: qwenMultimodal,
    image: ["qwen-image-3.0", "qwen-image-3.0-pro"],
    edit: ["qwen-image-3.0", "qwen-image-3.0-pro"],
    video: ["wan3.0-video", "wan3.0-video-prime", "happywan", "happywan-prime"],
  },
  doubao: {
    name: "火山方舟",
    vision: ["doubao-seed-2-1-lite-260915", "doubao-seed-2-1-pro-260915"],
    image: seedream, edit: seedream, video: seedance,
  },
  sand: {
    name: "Sand AI",
    vision: [], image: [], edit: [], video: ["magi-2"],
  },
} as const;

export type MediaProvider = keyof typeof mediaModels;
export type MediaUse = "vision" | "image" | "edit" | "video";
export type MediaChoice = { provider: MediaProvider; model: string; mode: "fixture" | "live" };
export type VideoResolution = "480p" | "720p" | "1080p" | "4K";
export type VideoGenerationSpec = { seconds: number; resolution: VideoResolution };
export type VideoModelCapability = {
  minSeconds: number; maxSeconds: number; resolutions: readonly VideoResolution[]; requiresWorkspace?: boolean;
};

export const videoModelCapabilities: Record<MediaProvider, Record<string, VideoModelCapability>> = {
  qwen: {
    "wan3.0-video": { minSeconds: 2, maxSeconds: 15, resolutions: ["480p", "720p", "1080p"] },
    "wan3.0-video-prime": { minSeconds: 2, maxSeconds: 15, resolutions: ["480p", "720p", "1080p"] },
    happywan: { minSeconds: 2, maxSeconds: 15, resolutions: ["480p", "720p", "1080p"], requiresWorkspace: true },
    "happywan-prime": { minSeconds: 2, maxSeconds: 15, resolutions: ["480p", "720p", "1080p"], requiresWorkspace: true },
  },
  doubao: Object.fromEntries(seedance.map(id => [id, {
    minSeconds: 4, maxSeconds: 15,
    resolutions: seedanceRates[id].length === 1 ? ["480p", "720p"] : ["480p", "720p", "1080p", "4K"],
  } satisfies VideoModelCapability])),
  sand: {
    "magi-2": { minSeconds: 4, maxSeconds: 15, resolutions: ["1080p"] },
  },
};

export function videoCapability(choice: MediaChoice) {
  const capability = videoModelCapabilities[choice.provider][choice.model];
  if (!capability) throw new Error("当前模型不支持视频生成");
  return capability;
}

export function defaultVideoResolution(choice: MediaChoice): VideoResolution {
  const resolutions = videoCapability(choice).resolutions;
  return resolutions.includes("720p") ? "720p" : resolutions[0];
}

export function videoGenerationSpec(choice: MediaChoice, value: unknown, fallbackSeconds: number): VideoGenerationSpec {
  const input = (value ?? {}) as Partial<VideoGenerationSpec>;
  const seconds = input.seconds ?? fallbackSeconds;
  const resolution = input.resolution ?? defaultVideoResolution(choice);
  const capability = videoCapability(choice);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > capability.maxSeconds) throw new Error(`视频时长须为 1–${capability.maxSeconds} 秒的整数`);
  if (!capability.resolutions.includes(resolution)) throw new Error("当前视频模型不支持该清晰度");
  return { seconds, resolution };
}

export type ShopVideoTask = MediaChoice & {
  submitted?: Pick<import("./generation-preview").GenerationPreview, "version" | "prompt" | "references" | "requestSeconds" | "digest">;
  id: string; shotId: string; revision: number; remoteId?: string; error?: string; outputToken?: string;
  status: "submitting" | "queued" | "running" | "ready" | "failed" | "unknown" | "obsolete";
  created: number; estimate?: CostEstimate; spec?: VideoGenerationSpec;
  actual?: { amount?: number; currency: "CNY" | "USD"; basis: string; status: "settled" | "pending" };
};

export function mediaChoice(value: unknown, use: MediaUse): MediaChoice | undefined {
  if (value === undefined || value === null) return;
  const data = value as Partial<MediaChoice>;
  if ((data.provider !== "qwen" && data.provider !== "doubao" && data.provider !== "sand") ||
    (data.mode !== "fixture" && data.mode !== "live") ||
    typeof data.model !== "string" || !(mediaModels[data.provider][use] as readonly string[]).includes(data.model)) {
    throw new Error("请为当前操作选择支持该用途的模型");
  }
  return { provider: data.provider, model: data.model, mode: data.mode };
}
