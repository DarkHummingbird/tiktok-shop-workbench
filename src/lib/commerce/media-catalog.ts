import type { CostEstimate } from "./cost-estimate";

export const mediaModels = {
  qwen: {
    name: "阿里云百炼",
    vision: ["qwen3.8-flash", "qwen-vl-plus"],
    image: ["qwen-image-3.0", "qwen-image-3.0-pro"],
    edit: ["qwen-image-3.0", "qwen-image-3.0-pro"],
    video: ["wan3.0-video", "wan3.0-video-prime", "happywan", "happywan-prime"],
  },
  doubao: {
    name: "火山方舟",
    vision: ["doubao-seed-2-1-lite-260915", "doubao-seed-2-1-pro-260915"],
    image: ["doubao-seedream-5-0-pro-260628"],
    edit: ["doubao-seedream-5-0-pro-260628"],
    video: ["doubao-seedance-2-5-260628"],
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
  doubao: {
    "doubao-seedance-2-5-260628": { minSeconds: 4, maxSeconds: 15, resolutions: ["480p", "720p", "1080p", "4K"] },
  },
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
  id: string; shotId: string; revision: number; remoteId?: string; error?: string; outputToken?: string;
  status: "submitting" | "queued" | "running" | "ready" | "failed" | "unknown" | "obsolete";
  created: number; estimate?: CostEstimate; spec?: VideoGenerationSpec;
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
