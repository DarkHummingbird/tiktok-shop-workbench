import type { TextRate } from "./cost-estimate";
export const aiProviders = {
  gemini: { label: "Google Gemini", defaultModel: "gemini-flash-latest", models: [], mediaOnly: false },
  openai: { label: "OpenAI GPT", defaultModel: "gpt-6.1-terra", models: [], mediaOnly: false },
  claude: { label: "Anthropic Claude", defaultModel: "claude-haiku-5-5", models: [], mediaOnly: false },
  deepseek: { label: "DeepSeek", defaultModel: "deepseek-v4-flash", models: [], mediaOnly: false },
  qwen: { label: "阿里云百炼 · 千问（中国内地）", defaultModel: "qwen-plus", models: ["qwen-plus", "qwen-flash", "qwen-max"], mediaOnly: false },
  doubao: { label: "火山方舟 · 豆包（北京）", defaultModel: "doubao-seed-2-1-lite-260915", models: ["doubao-seed-2-1-lite-260915", "doubao-seed-2-1-pro-260915", "doubao-seed-2-1-turbo-260628"], mediaOnly: false },
  minimax: { label: "MiniMax（中国站）", defaultModel: "MiniMax-M2.7", models: ["MiniMax-M2.7", "MiniMax-M2.7-highspeed"], mediaOnly: false },
  sand: { label: "Sand AI · MAGI-2", defaultModel: "magi-2", models: ["magi-2"], mediaOnly: true },
} as const;
export type ShopAIProvider = keyof typeof aiProviders;
export type ShopAIConnection = { provider: ShopAIProvider; configured: boolean; model: string; workspace?: string; textRate?: TextRate };
export type ShopAIModels = { source: "account" | "presets"; models: string[] };
