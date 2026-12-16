import { bailianRate, clearDirectory, recentRates, rememberDirectory, supportsBailianText } from "./bailian-directory";
import { canUseCustomText, modelUses, selectedText, textOverride, validateSelection } from "./model-selection";
import { SCRIPT_OUTPUT_LIMIT, type TextRate } from "./cost-estimate";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { getDataDir } from "@/lib/paths";
import { aiProviders, type DirectoryRates, type ShopAIConnection, type ShopAIModels, type ShopAIProvider } from "./ai-catalog";

const bases: Record<ShopAIProvider, string> = {
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  openai: "https://api.openai.com/v1",
  claude: "https://api.anthropic.com/v1",
  deepseek: "https://api.deepseek.com",
  qwen: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  doubao: "https://ark.cn-beijing.volces.com/api/v3",
  minimax: "https://api.minimax.chat/v1",
  sand: "https://api.sand.ai/compatible/ark/api/v3",
};
const dir = () => join(getDataDir(), "shop-ai-connections");
type Credentials = { directoryRates?: DirectoryRates; enabledModels?: string[]; key: string; model: string; workspace?: string; textRate?: TextRate };

export async function readAIConnection(provider: ShopAIProvider): Promise<Credentials | undefined> {
  try { return JSON.parse(await readFile(join(dir(), provider + ".json"), "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new Error("无法读取本机 API 配置");
  }
}

export async function aiConnections(): Promise<ShopAIConnection[]> {
  return Promise.all((Object.keys(aiProviders) as ShopAIProvider[]).map(async provider => {
    const data = await readAIConnection(provider);
    return { provider, configured: Boolean(data?.key), model: data?.model ?? aiProviders[provider].defaultModel, enabledModels: data?.enabledModels, directoryRates: data?.directoryRates, workspace: data?.workspace, textRate: data?.textRate };
  }));
}

export async function saveAIConnection(provider: ShopAIProvider, key: string, model: string, workspace = "", textRate?: unknown, selection?: unknown) {
  if (workspace && (provider !== "qwen" || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(workspace))) throw new Error("百炼业务空间 ID 无效");
  model ||= aiProviders[provider].defaultModel;
  const existing = await readAIConnection(provider);
  let rate: TextRate | undefined;
  if (textRate === undefined && existing?.model === model) rate = existing.textRate;
  else if (textRate != null) {
    const value = textRate as Partial<TextRate>;
    if ((value.currency !== "CNY" && value.currency !== "USD") || [value.input, value.output].some(
      amount => typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 100000,
    )) throw new Error("文字模型单价无效");
    rate = { currency: value.currency, input: value.input!, output: value.output! };
  }
  const effectiveKey = key || existing?.key;
  const sameScope = existing && existing.key === effectiveKey && existing.workspace === (workspace || undefined);
  const available: DirectoryRates = provider === "qwen" && workspace && effectiveKey ? {
    ...(sameScope ? existing.directoryRates : undefined), ...recentRates(dir(), effectiveKey, workspace),
  } : {};
  const requested = selection === undefined ? existing?.enabledModels : selection;
  if (!sameScope && Array.isArray(requested) && requested.some(id => typeof id === "string" &&
      existing?.directoryRates && Object.hasOwn(existing.directoryRates,id) && !Object.hasOwn(available,id))) {
    throw new Error("更换 Key 或业务空间前，请先移除按百炼目录计价的型号，保存后从新目录重新添加。");
  }
  const enabledModels = requested === undefined ? undefined : validateSelection(provider, requested, model, !!rate, available);
  const chosen = Object.entries(available).filter(([id]) => enabledModels?.includes(id));
  const directoryRates = chosen.length ? Object.fromEntries(chosen) : undefined;
  const credentials = { enabledModels, directoryRates, key: effectiveKey, model, workspace: workspace || undefined, textRate: rate };
  if (!credentials.key || !/^[!-~]{8,512}$/.test(credentials.key)) throw new Error("请输入有效的 API Key");
  if (model && !/^[A-Za-z0-9_.:/-]{1,160}$/.test(model)) throw new Error("模型 ID 格式无效");
  const folder = dir();
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const target = join(folder, provider + ".json");
  const staging = target + "." + randomUUID();
  try {
    await writeFile(staging, JSON.stringify(credentials), { flag: "wx", mode: 0o600 });
    await rename(staging, target);
  } finally {
    await rm(staging, { force: true });
  }
  return { provider, configured: true, enabledModels, directoryRates, model, workspace: credentials.workspace, textRate: credentials.textRate };
}

export async function removeAIConnection(provider: ShopAIProvider) {
  if (provider === "qwen") clearDirectory();
  await rm(join(dir(), provider + ".json"), { force: true });
}

async function vendorRequest(provider: ShopAIProvider, key: string, path: string, body?: object, query?: URLSearchParams, base = bases[provider]) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (provider === "gemini") headers["x-goog-api-key"] = key;
  else if (provider === "claude") {
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  } else headers.Authorization = "Bearer " + key;
  let response: Response;
  try {
    response = await fetch(base + path + (query?.size ? "?" + query : ""), {
      headers, method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(body ? 90000 : 12000), cache: "no-store", redirect: "error",
    });
  } catch {
    throw new Error("无法连接厂商服务，请检查本机网络后重试");
  }
  if (!response.ok) {
    const tips: Record<number, string> = {
      400: "请核对模型 ID 与请求能力", 401: "请核对 API Key", 403: "请检查账号、地域和模型权限",
      404: "模型或接口未找到，请核对模型 ID", 429: "请检查额度或稍后重试",
    };
    throw new Error(`厂商返回 HTTP ${response.status}。${tips[response.status] ?? "请检查厂商状态或账户余额"}`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error("厂商返回格式无效");
  }
}

export async function listAIModels(provider: ShopAIProvider): Promise<ShopAIModels> {
  const data = await readAIConnection(provider);
  if (!data?.key) throw new Error("请先保存 API Key");
  const presets = aiProviders[provider].models;
  if (provider === "qwen" && data.workspace) {
    const models = new Set<string>();
    const domains: Record<string,string> = Object.create(null);
    const directoryRates: DirectoryRates = Object.create(null);
    const base = `https://${data.workspace}.cn-beijing.maas.aliyuncs.com/api/v1`;
    for (let page = 1; page <= 40; page++) {
      const query = new URLSearchParams({ page_no: String(page), page_size: "100" });
      const result = await vendorRequest(provider, data.key, "/models", undefined, query, base);
      const output = result?.output;
      if (result.success !== true || !Array.isArray(output?.models)) throw new Error("百炼未返回有效的模型列表");
      for (const item of output.models) {
        const id = item?.model;
        if (typeof id !== "string" || !/^[A-Za-z0-9_.:/-]{1,160}$/.test(id)) continue;
        models.add(id);
        if (!supportsBailianText(item) || !canUseCustomText(provider, id)) continue;
        domains[id] = "LLM";
        if (modelUses(provider, id).length) continue;
        const rate = bailianRate(item);
        if (rate) directoryRates[id] = rate;
      }
      if (output.models.length === 0 || page * output.page_size >= output.total) {
        rememberDirectory(dir(), data.key, data.workspace, directoryRates);
        return { source: "account", models: [...models].sort(),
          ...(Object.keys(domains).length && { domains }),
          ...(Object.keys(directoryRates).length && { directoryRates }) };
      }
    }
    throw new Error("百炼模型列表分页异常");
  }
  if (provider === "sand" || provider === "qwen") return { source: "presets", models: [...new Set([...presets, ...(data.model ? [data.model] : [])])] };

  const models = new Set<string>();
  const domains: Record<string, string> = {};
  const query = new URLSearchParams();
  const google = provider === "gemini";
  const claude = provider === "claude";
  if (google) query.set("pageSize", "100");
  if (claude) query.set("limit", "100");
  // Follow pagination only on the fixed official host.
  const seen = new Set<string>();
  while (true) {
    const page = await vendorRequest(provider, data.key, "/models", undefined, query,
      provider === "minimax" ? "https://api.minimax.cn/v1" : bases[provider]);
    const entries = google ? page?.models : page?.data;
    if (!Array.isArray(entries)) throw new Error("厂商未返回有效的模型列表");
    for (const item of entries) {
      const id = google && typeof item?.name === "string" ? item.name.replace(/^models\//, "") : item?.id;
      if (typeof id === "string" && /^[A-Za-z0-9_.:/-]{1,160}$/.test(id)) {
        // Ark advertises two equivalent IDs for the April Seedream 4.0 version.
        const canonical = provider === "doubao" && id === "doubao-seedream-4-0-20260415" ? "doubao-seedream-4-0-260415" : id;
        models.add(canonical);
        if (provider === "doubao" && ["LLM","VLM","ImageGeneration","VideoGeneration","3DGeneration","Audio","Embedding"].includes(item?.domain)) {
          domains[canonical] = item.domain;
        }
      }
    }
    const cursor = google ? page.nextPageToken : claude && page.has_more ? page.last_id : undefined;
    if (!cursor) break;
    if (typeof cursor !== "string" || seen.has(cursor) || seen.size >= 40) throw new Error("厂商模型列表分页异常");
    seen.add(cursor);
    query.set(google ? "pageToken" : "after_id", cursor);
  }
  return { source: "account", models: [...models].sort(), ...(Object.keys(domains).length ? { domains } : {}) };
}

export function resolveTextModel(provider: ShopAIProvider, saved: Credentials, requested: unknown) {
  const model = requested === undefined ? saved.model : requested;
  if (typeof model !== "string" || !selectedText({ provider, configured: true, model: saved.model,
    enabledModels: saved.enabledModels, directoryRates: saved.directoryRates }).includes(model)) throw new Error("文字模型未启用，请刷新后重新选择");
  return { ...saved, model, textRate: textOverride({ ...saved, provider }, model) };
}

export async function generateShopAIText(provider: ShopAIProvider, prompt: string, approvedConfig?: Credentials) {
  if (aiProviders[provider].mediaOnly) throw new Error("该厂商连接仅用于视频生成");
  const config = approvedConfig ?? await readAIConnection(provider);
  if (!config?.key || !config.model) throw new Error("请在 API 与模型中保存厂商 Key 和文字模型 ID");
  const { model } = resolveTextModel(provider, config, config.model);
  let text: unknown;
  if (provider === "gemini") {
    const result = await vendorRequest(provider, config.key, `/models/${encodeURIComponent(model.replace(/^models\//, ""))}:generateContent`, {
      contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: SCRIPT_OUTPUT_LIMIT },
    });
    text = result.candidates?.[0]?.content?.parts?.filter((part: {thought?: boolean}) => !part.thought)
      .map((part: {text?: string}) => part.text).join("");
  } else if (provider === "claude") {
    const result = await vendorRequest(provider, config.key, "/messages", {
      model, max_tokens: SCRIPT_OUTPUT_LIMIT, messages: [{ role: "user", content: prompt }],
    });
    text = result.content?.filter((item: {type: string}) => item.type === "text")
      .map((item: {text?: string}) => item.text).join("");
  } else {
    // Ark's max_tokens caps only the answer. Include reasoning in the
    // output budget on hosted chat models, without changing custom endpoints.
    const arkChat = provider === "doubao" && modelUses(provider,model).includes("text");
    const result = await vendorRequest(provider, config.key, "/chat/completions", {
      model, messages: [{ role: "user", content: prompt }],
      ...(provider === "openai" || arkChat ? { max_completion_tokens: SCRIPT_OUTPUT_LIMIT } : { max_tokens: SCRIPT_OUTPUT_LIMIT }),
      ...(provider === "qwen" && model.startsWith("qwen") ? { enable_thinking: false } : {}),
      ...(provider === "doubao" && model.startsWith("doubao-seed-2-1-") ? { thinking: { type: "disabled" } } : {}),
    }, undefined, provider === "qwen" && config.workspace
      ? `https://${config.workspace}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` : bases[provider]);
    if (result.base_resp?.status_code) throw new Error("MiniMax 未接受请求，请核对账户和模型权限");
    text = result.choices?.[0]?.message?.content;
  }
  if (typeof text !== "string" || !text.trim()) throw new Error("模型未返回可用文字，请检查模型是否支持文本生成");
  return { model, text: text.replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, "") };
}
