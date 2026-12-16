import type { TextRate } from "./cost-estimate";
// Curated independently of the account directory, which can include unrelated modalities.
export const qwenMultimodal = ["qwen3.8-flash", "qwen3.8-max", "qwen4-max"] as const;
const names = new Map([
  ["doubao-seedream-5-5-261028", "Seedream 5.5"],
  ["doubao-seedream-5-0-pro-260628", "Seedream 5.0 Pro"],
  ["doubao-seedream-5-0-flash-260915", "Seedream 5.0 Flash"],
  ["doubao-seedream-4-0-260415", "Seedream 4.0"],
  ["doubao-seedance-2-5-260628", "Seedance 2.5"],
  ["doubao-seedance-2-5-flash-261115", "Seedance 2.5 Flash"],
  ["doubao-seedance-2-0-260128", "Seedance 2.0"],
  ["doubao-seedance-2-0-fast-260128", "Seedance 2.0 Fast"],
  ["doubao-seedance-2-0-mini-260615", "Seedance 2.0 Mini"],
  ["doubao-seed-2-1-lite-260915", "Seed 2.1 Lite"],
  ["doubao-seed-2-1-pro-260915", "Seed 2.1 Pro"],
  ["doubao-seed-2-1-turbo-260628", "Seed 2.1 Turbo"],
  ["qwen3.8-flash", "Qwen3.8 Flash"],
  ["qwen3.8-max", "Qwen3.8 Max"],
  ["qwen4-max", "Qwen4 Max"],
  ["qwen-image-3.0", "Qwen Image 3.0"],
  ["qwen-image-3.0-pro", "Qwen Image 3.0 Pro"],
  ["wan3.0-video", "万 3.0"],
  ["wan3.0-video-prime", "万 3.0 Prime"],
  ["happywan", "HappyWan"],
  ["happywan-prime", "HappyWan Prime"],
]);
export function modelName(id: string) {
  return names.get(id) ?? id;
}

export const aiProviders = {
  gemini: { label: "Google Gemini", defaultModel: "gemini-flash-latest", models: ["gemini-flash-latest", "gemini-3.8-flash"], mediaOnly: false },
  openai: { label: "OpenAI GPT", defaultModel: "gpt-6.1-terra", models: ["gpt-6.1-terra", "gpt-6.1-sol"], mediaOnly: false },
  claude: { label: "Anthropic Claude", defaultModel: "claude-haiku-5-5", models: ["claude-haiku-5-5", "claude-sonnet-5-5"], mediaOnly: false },
  deepseek: { label: "DeepSeek", defaultModel: "deepseek-flash", models: ["deepseek-flash", "deepseek-v4-pro"], mediaOnly: false },
  qwen: { label: "阿里云百炼 · 千问（中国内地）", defaultModel: qwenMultimodal[0], models: qwenMultimodal, mediaOnly: false },
  doubao: { label: "火山方舟 · 豆包（北京）", defaultModel: "doubao-seed-2-1-lite-260915", models: ["doubao-seed-2-1-lite-260915", "doubao-seed-2-1-pro-260915", "doubao-seed-2-1-turbo-260628"], mediaOnly: false },
  minimax: { label: "MiniMax（中国站）", defaultModel: "MiniMax-M2.7", models: ["MiniMax-M2.7", "MiniMax-M2.7-highspeed"], mediaOnly: false },
  sand: { label: "Sand AI · MAGI-2", defaultModel: "magi-2", models: ["magi-2"], mediaOnly: true },
} as const;
export type ShopAIProvider = keyof typeof aiProviders;
const platforms: Record<ShopAIProvider, string> = {
  deepseek: "DeepSeek 官方", doubao: "火山方舟", qwen: "阿里云百炼",
  gemini: "Google", openai: "OpenAI", claude: "Anthropic", minimax: "MiniMax", sand: "Sand AI",
};

export function platformName(provider: string) {
  return Object.hasOwn(platforms, provider) ? platforms[provider as ShopAIProvider] : provider;
}

export function modelLabel(provider: string, model: string) {
  // Keep edition, snapshot and any partner prefix distinct. Never parse this label for routing.
  const name = modelName(model)
    .replace(/^deepseek-v4[-.]1-flash-economy-/, "DeepSeek V4.1 Flash Economy ")
    .replace(/^deepseek-v4[-.]1-flash(?:-|$)/, "DeepSeek V4.1 Flash ")
    .replace(/^deepseek-v4-pro(?:-|$)/, "DeepSeek V4 Pro ")
    .replace(/^deepseek-v4-flash(?:-|$)/, "DeepSeek V4 Flash ")
    .replace(/^deepseek-flash$/, "DeepSeek Flash").trim();
  return name + " · " + platformName(provider);
}

export type DirectoryRates = Record<string, TextRate>;
export type ShopAIConnection = { directoryRates?: DirectoryRates; provider: ShopAIProvider; configured: boolean; model: string; enabledModels?: string[]; workspace?: string; textRate?: TextRate };
export type ShopAIModels = { directoryRates?: DirectoryRates; source: "account" | "presets"; models: string[]; domains?: Record<string, string> };
