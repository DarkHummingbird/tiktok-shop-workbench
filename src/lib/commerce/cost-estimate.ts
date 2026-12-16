import { seedanceRate, videoGenerationSpec, type MediaChoice, type MediaProvider, type VideoGenerationSpec, type VideoResolution } from "./media-catalog";

// Wallet rates, without credits, tax or cash-back. Prices and FX are date-stamped,
// so an offline preview can never silently claim a live market quote.
export const costSources = {
  pricingDate: "2026-12-10",
  fxDate: "2026-12-09",
  usdCny: 6.7081,
  fx: "https://www.chinamoney.com.cn/chinese/bkccpr/index.html",
  qwen: "https://help.aliyun.com/zh/model-studio/model-pricing",
  doubao: "https://console.volcengine.com/ark/region:cn-beijing/docs/model-pricing",
  openai: "https://developers.openai.com/api/docs/models/gpt-6.1-terra",
  gemini: "https://ai.google.dev/gemini-api/docs/pricing",
  claude: "https://platform.claude.com/docs/en/about-claude/pricing",
  deepseek: "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/",
  minimax: "https://platform.minimax.io/docs/pricing/overview",
  sand: "https://platform.sand.ai/docs/model-pricing/",
} as const;

export type TextRate = { currency: "CNY" | "USD"; input: number; output: number; directoryDate?: string };
type Price = { lower: number; upper: number; basis: string; source?: string; usd?: boolean; pricingDate?: string };
type TokenPrice = TextRate & { checked?: string; low?: [number, number]; assumption?: string };
export const SCRIPT_OUTPUT_LIMIT = 4096;

// DeepSeek routes both legacy Flash IDs to the current model at the same price.
const deepseekFlash: TokenPrice = {
  currency: "CNY", input: 2, output: 8, low: [1, 4],
  assumption: "空闲／高峰价，按未命中缓存", checked: "2026-12-16",
};
// Rates are scoped to the billing platform, even for identically named models.
const domestic = (input: number, output: number, low?: [number, number]): TokenPrice => ({
  currency: "CNY", input, output, checked: "2026-12-16",
  ...(low && { low, assumption: "空闲／高峰价，按未命中缓存" }),
});
const flash41 = domestic(2, 8, [1, 4]);
const economy41 = domestic(1.6, 6.4, [.8, 3.2]);
const textModelRates: Record<string, TokenPrice> = {
  "openai:gpt-6.1-terra": { currency: "USD", input: 1, output: 5 },
  "openai:gpt-6.1-sol": { currency: "USD", input: 2, output: 10 },
  "claude:claude-haiku-5-5": { currency: "USD", input: .1, output: .5 },
  "claude:claude-sonnet-5-5": { currency: "USD", input: 2, output: 10 },
  "gemini:gemini-3.8-flash": { currency: "USD", input: .75, output: 3.75, assumption: "现行档期参考价" },
  "gemini:gemini-flash-latest": { currency: "USD", input: .75, output: 3.75, assumption: "按 Gemini 3.8 Flash 参考，latest 别名可能换版" },
  "deepseek:deepseek-flash": deepseekFlash,
  "deepseek:deepseek-v4-flash": deepseekFlash,
  "deepseek:deepseek-v4-flash-vision-exp": deepseekFlash,
  "deepseek:deepseek-v4-pro": { currency: "CNY", input: 9, output: 27, low: [4.5, 13.5], assumption: "空闲／高峰价，按未命中缓存", checked: "2026-12-16" },
  "qwen:qwen-plus": { currency: "CNY", input: .8, output: 2, assumption: "北京短上下文，非思考模式" },
  "qwen:qwen-flash": { currency: "CNY", input: .15, output: 1.5, assumption: "北京短上下文" },
  "qwen:qwen3.8-flash": { currency: "CNY", input: .8, output: 2.7, checked: "2026-12-16" },
  "qwen:qwen3.8-max": { currency: "CNY", input: 12, output: 36, checked: "2026-12-16" },
  "qwen:qwen4-max": { currency: "CNY", input: 10, output: 30, checked: "2026-12-16" },
  "minimax:MiniMax-M2.7": { currency: "USD", input: .3, output: 1.2, assumption: "按国际公开价换算，中国站可填写实际单价" },
  "minimax:MiniMax-M2.7-highspeed": { currency: "USD", input: .6, output: 2.4, assumption: "按国际公开价换算，中国站可填写实际单价" },
  "qwen:qwen-max": { currency: "CNY", input: 2.4, output: 9.6 },
  "qwen:qwen-vl-plus": { currency: "CNY", input: .8, output: 2 },
  "qwen:qwen3-vl-plus": { currency: "CNY", input: 1, output: 10, assumption: "北京短上下文" },
  "qwen:deepseek-v4.1-flash": flash41,
  "qwen:deepseek-v4.1-flash-1017": flash41,
  "qwen:vanchin/deepseek-v4.1-flash": flash41,
  "qwen:deepseek-v4-pro": domestic(12, 24),
  "qwen:vanchin/deepseek-v4-pro": domestic(12, 24),
  "qwen:deepseek-v4-pro-0813": domestic(9, 27, [4.5, 13.5]),
  "qwen:vanchin/deepseek-v4-pro-0813": domestic(9, 27, [4.5, 13.5]),
  "doubao:doubao-seed-evolving": { ...domestic(3, 15), assumption: "滚动版本，单价可能调整" },
  "doubao:deepseek-v4-flash-ga-260731": domestic(3, 9),
  "doubao:coze-2-2-turbo-261215": domestic(3, 15),
  "doubao:doubao-seed-2-2-turbo-261215": domestic(3, 15),
  "doubao:deepseek-v4-1-flash-260910": flash41,
  "doubao:deepseek-v4-1-flash-261017": flash41,
  "doubao:deepseek-v4-1-flash-261214": flash41,
  "doubao:deepseek-v4-1-flash-1214-261214": flash41,
  "doubao:deepseek-v4-1-flash-economy-261017": economy41,
  "doubao:deepseek-v4-1-flash-1214-economy-261214": economy41,
  "doubao:deepseek-v4-pro-ga-260813": domestic(9, 27, [4.5, 13.5]),
  "doubao:glm-5-4-261123": domestic(8, 28),
  "doubao:kimi-k3-1-pro-261024": domestic(13, 68),
  "doubao:doubao-seed-2-1-lite-260915": { currency: "CNY", input: .8, output: 2.7 },
  "doubao:doubao-seed-2-1-pro-260915": { currency: "CNY", input: 6, output: 30 },
  "doubao:doubao-seed-2-1-turbo-260628": { currency: "CNY", input: 3, output: 15 },
};

export function builtInTextRate(provider: string, model: string): TokenPrice | undefined {
  return textModelRates[provider + ":" + model.replace(/^models\//, "")];
}

export function roughTokens(input: string) {
  const wide = (input.match(/[^\u0000-\u007f]/gu) ?? []).length;
  return Math.ceil(wide * 1.15 + (input.length - wide) / 3.6) + 24;
}

export function textEstimate(provider: string, model: string, input: string, outputLimit = SCRIPT_OUTPUT_LIMIT,
  override?: TextRate, imageCount = 0): Price | undefined {
  const row: TokenPrice | undefined = override ?? builtInTextRate(provider, model);
  if (!row) return undefined;
  const manual = override && !override.directoryDate;
  const baseInput = roughTokens(input);
  const lowInput = Math.ceil(baseInput * .8) + imageCount * 256;
  const highInput = Math.ceil(baseInput * 1.25) + imageCount * 2048;
  const lowOutput = Math.min(outputLimit, 400);
  const factor = row.currency === "USD" ? costSources.usdCny : 1;
  const [lowIn, lowOut] = row.low ?? [row.input, row.output];
  return {
    lower: (lowInput * lowIn + lowOutput * lowOut) / 1_000_000 * factor,
    upper: (highInput * row.input + outputLimit * row.output) / 1_000_000 * factor,
    basis: `输入约 ${lowInput}–${highInput} Token，输出约 ${lowOutput}–${outputLimit} Token${imageCount ? `，含 ${imageCount} 张参考图的输入量` : ""}${row.assumption ? "；" + row.assumption : ""}${manual ? "，按本机填写的单价" : row.directoryDate ? "，按百炼目录各档最高单价估算" : ""}`,
    source: manual ? undefined : costSources[provider as keyof typeof costSources] as string | undefined,
    usd: row.currency === "USD",
    pricingDate: manual ? undefined : row.directoryDate ?? row.checked ?? costSources.pricingDate,
  };
}

// Explicit dimensions keep the API request in the same billing tier as the quote.
export function seedreamSize(model: string, width: number, height: number) {
  if (model === "doubao-seedream-4-0-260415" || width * height > 2610000) return "2K";
  return `${width}x${height}`;
}

export function imageEstimate(choice: MediaChoice, outputs: number, referencesPerRequest: number, width: number, height: number): Price {
  const pixels = width * height;
  if (choice.provider === "doubao") {
    const size = seedreamSize(choice.model, width, height);
    const large = size === "2K";
    let output: number, input: number;
    switch (choice.model) {
      case "doubao-seedream-4-0-260415": output = .20; input = 0; break;
      case "doubao-seedream-5-0-flash-260915": output = .12; input = 0; break;
      case "doubao-seedream-5-0-pro-260628": output = large ? .60 : .30; input = Math.max(0, referencesPerRequest - 1) * .02; break;
      case "doubao-seedream-5-5-261028": output = large ? .23 : .13; input = referencesPerRequest * .05; break;
      default: throw new Error("该图片型号暂无报价");
    }
    const total = (output + input) * outputs;
    return { lower: total, upper: total, pricingDate: "2026-12-16", source: costSources.doubao,
      basis: `输出 ${outputs} 张，每张单独请求 ${size}，每次输出 ¥${output.toFixed(2)} + ${referencesPerRequest} 张参考图 ¥${input.toFixed(2)}，按实际像素结算` };
  }
  if (choice.provider !== "qwen") throw new Error("请选择图片模型");
  const pro = choice.model === "qwen-image-3.0-pro";
  const tier = pixels <= 1024 * 1024 ? "1K" : "2K";
  const output = pro ? tier === "2K" ? .50 : .25 : .18;
  const total = (output + referencesPerRequest * .02) * outputs;
  return {
    lower: total, upper: total,
    basis: `输出 ${outputs} 张，每张单独请求，单次送 ${referencesPerRequest} 张参考图；目标 ${width}×${height}，按 ${tier} 输出档 ${output} 元/张，每张参考图 0.02 元`,
    source: costSources[choice.provider], pricingDate: costSources.pricingDate,
  };
}

export function requestedVideoSeconds(provider: MediaProvider, seconds: number) {
  return Math.max(seconds, provider === "qwen" ? 2 : 4);
}

const videoPixels: Record<VideoResolution, [number, number] | undefined> = {
  "480p": [480, 854], "720p": [720, 1280], "1080p": [1080, 1920], "4K": [2160, 3840],
};
const qwenVideoRates: Record<string, Partial<Record<VideoResolution, number>>> = {
  "wan3.0-video": { "480p": .3, "720p": .6, "1080p": 1.2 },
  "wan3.0-video-prime": { "480p": .45, "720p": .9, "1080p": 1.8 },
  happywan: { "480p": .3, "720p": .6, "1080p": 1.2 },
  "happywan-prime": { "480p": .45, "720p": .9, "1080p": 1.8 },
};

export function videoEstimate(choice: MediaChoice, input: VideoGenerationSpec): Price {
  const spec = videoGenerationSpec(choice, input, input.seconds);
  const duration = requestedVideoSeconds(choice.provider, spec.seconds);
  const base = `按厂商生成 ${duration} 秒、${spec.resolution} 计算，送 1 张首帧${duration > spec.seconds ? `，剪辑使用 ${spec.seconds} 秒` : ""}`;
  if (choice.provider === "qwen") {
    const rate = qwenVideoRates[choice.model]?.[spec.resolution];
    if (rate === undefined) throw new Error("当前视频模型没有该规格的价格");
    const standardRate = qwenVideoRates["wan3.0-video"][spec.resolution]!;
    const mayDowngrade = choice.model === "wan3.0-video-prime";
    const lower = duration * (mayDowngrade ? standardRate : rate);
    const upper = duration * rate;
    return { lower, upper, source: costSources.qwen, pricingDate: costSources.pricingDate,
      basis: base + `；输出 ${rate} 元/秒，无输入视频，开关声音同价${mayDowngrade ? `；资源紧张时可能按标准版 ${standardRate} 元/秒结算` : ""}` };
  }
  if (choice.provider === "sand") {
    const total = duration * .08 * costSources.usdCny;
    return { lower: total, upper: total, usd: true,
      basis: base + "；官方价 0.08 美元/秒，仅支持 1080p；首帧输入不加价", source: costSources.sand, pricingDate: costSources.pricingDate };
  }
  const pixels = videoPixels[spec.resolution]!;
  const rate = seedanceRate(choice.model, spec.resolution);
  const formula = duration * pixels[0] * pixels[1] * 24 / 1024 * rate / 1_000_000;
  return { lower: formula * .9, upper: formula * 1.1,
    basis: base + `；按无输入视频档 ${rate} 元/百万 Token 及 9:16、24fps 估算，首帧张数不单独计价`, source: costSources.doubao, pricingDate: "2026-12-16" };
}

export function cny(amount: number) {
  return amount > 0 && amount < .01 ? "¥" + amount.toFixed(4) : "¥" + amount.toFixed(2);
}

export function costAmount(price: Price | undefined) {
  if (!price) return "暂无单价，无法估算";
  // Small requests should not be rounded down to free.
  return cny(price.lower) === cny(price.upper) ? cny(price.upper) : cny(price.lower) + "–" + cny(price.upper);
}

export type { Price as CostEstimate };

// Show live spend separately from the public-price comparison for fixture runs.
export function summarizeGenerationCosts(parts: { choice: MediaChoice; estimate: Price }[]) {
  if (!parts.length) return;
  const live = parts.filter(item => item.choice.mode === "live");
  const included = live.length ? live : parts;
  const estimate: Price = {
    lower: included.reduce((sum, item) => sum + item.estimate.lower, 0),
    upper: included.reduce((sum, item) => sum + item.estimate.upper, 0),
    usd: included.some(item => item.estimate.usd),
    basis: live.length
      ? `仅计入 ${live.length} 次真实请求，模拟生成不计费`
      : `${parts.length} 次模拟请求，仅供比价`,
  };
  return { simulation: !live.length, estimate };
}
