import { aiProviders, type DirectoryRates, type ShopAIConnection, type ShopAIProvider } from "./ai-catalog";
import { mediaModels, type MediaUse } from "./media-catalog";
import { builtInTextRate } from "./cost-estimate";

export type ModelUse = "text" | MediaUse;
export const useLabel = { text: "文字", vision: "识图", image: "生图", edit: "编辑", video: "视频" };

export function mediaFor(provider: ShopAIProvider) {
  return provider === "doubao" || provider === "qwen" || provider === "sand" ? mediaModels[provider] : undefined;
}

export function directoryRate(provider: ShopAIProvider, id: string, rates?: DirectoryRates) {
  return provider === "qwen" && rates && Object.hasOwn(rates, id) ? rates[id] : undefined;
}

export function textOverride(connection: Pick<ShopAIConnection, "provider" | "model" | "textRate" | "directoryRates">, id: string) {
  return (id === connection.model ? connection.textRate : undefined) ??
    directoryRate(connection.provider, id, connection.directoryRates);
}

export function modelUses(provider: ShopAIProvider, id: string, rates?: DirectoryRates): ModelUse[] {
  const media = mediaFor(provider);
  const uses: ModelUse[] = [];
  if (!aiProviders[provider].mediaOnly && (builtInTextRate(provider, id) || directoryRate(provider, id, rates))) uses.push("text");
  for (const use of ["vision", "image", "edit", "video"] as const) {
    if ((media?.[use] as readonly string[] | undefined)?.includes(id)) uses.push(use);
  }
  return uses;
}

export function presetModels(provider: ShopAIProvider) {
  const meta = aiProviders[provider];
  const media = mediaFor(provider);
  return Array.from(new Set([meta.defaultModel, ...meta.models, ...(media?.vision ?? []), ...(media?.image ?? []),
    ...(media?.edit ?? []), ...(media?.video ?? [])]));
}

// Existing files have one active text model and expose the previous media list.
// Newly supported models are opt-in. An explicit [] disables even the old default.
export function selectedModels(connection: ShopAIConnection): string[] {
  if (connection.enabledModels) return connection.enabledModels;
  if (!connection.configured) return [];
  const { provider, model } = connection;
  const media = mediaFor(provider);
  const original = provider === "doubao" ? [...mediaModels.doubao.vision, "doubao-seedream-5-0-pro-260628", "doubao-seedance-2-5-260628"]
    : [...(media?.vision ?? []), ...(media?.image ?? []), ...(media?.video ?? [])];
  return [...new Set([model, ...original].filter(Boolean))];
}

export function selectedText(connection: ShopAIConnection) {
  if (!connection.configured || aiProviders[connection.provider].mediaOnly) return [];
  // Without a saved list, only the original text model was authorized.
  return (connection.enabledModels ?? [connection.model]).filter(id => id &&
    (modelUses(connection.provider, id, connection.directoryRates).includes("text") || id === connection.model && !modelUses(connection.provider, id).length));
}

export function selectedMedia(connection: ShopAIConnection, use: MediaUse) {
  return selectedModels(connection).filter(id => modelUses(connection.provider, id).includes(use));
}

export function validateSelection(provider: ShopAIProvider, value: unknown, primary: string, custom: boolean, rates?: DirectoryRates) {
  if (!Array.isArray(value) || value.length > 500) throw new Error("模型选择列表无效");
  const ids = new Set<string>();
  for (const id of value) {
    if (typeof id !== "string" || !/^[A-Za-z0-9_.:/-]{1,160}$/.test(id)) throw new Error("模型 ID 格式无效");
    if (!modelUses(provider, id, rates).length && !(id === primary && custom && canUseCustomText(provider,id))) {
      throw new Error("所选型号尚未适配或缺少报价，请刷新账号目录后重试");
    }
    ids.add(id);
  }
  return [...ids];
}

export function canUseCustomText(provider: ShopAIProvider, id: string) {
  return !aiProviders[provider].mediaOnly && provider !== "deepseek" && !/seedance|seedream|embedding|image|audio|video|rerank|tts|^wan|^happywan/i.test(id);
}
