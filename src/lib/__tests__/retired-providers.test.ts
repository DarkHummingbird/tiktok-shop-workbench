// @vitest-environment node
import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { POST as probe } from "@/app/api/settings/probe-video-relay/route";
import { createProvider, getAvailableProviders } from "@/lib/providers";
import { useSettingsStore, restoreActiveSettings } from "@/lib/stores/settings-store";
import { resolveTTSConfig, TTS_PROVIDERS } from "@/lib/tts-presets";
import { retiredProvider } from "@/lib/retired-providers";
import { aiProviders } from "@/lib/commerce/ai-catalog";

describe("Shop 统一配置", () => {
  it.each([
    ["atlas-cloud", "https://api.atlascloud.ai/api/v1"],
    ["fal-ai", "https://queue.fal.run/"],
    ["replicate", "https://api.replicate.com/v1"],
  ])("原版工厂、别名和旧连接都不能启用 %s", async (name, baseUrl) => {
    const response = await probe(new NextRequest("http://localhost/api/settings/probe-video-relay", {
      method: "POST", body: JSON.stringify({ baseUrl }),
    }));
    expect(response.status).toBe(410);
    expect(getAvailableProviders().map(item => item.name)).not.toContain(name);
    expect(() => createProvider({ name, baseUrl: "", apiKey: "sample" })).toThrow("停用");
    expect(() => createProvider({ name: "openai", baseUrl, apiKey: "sample" })).toThrow("停用");
    expect(resolveTTSConfig({ enabled: true, apiKey: "sample", baseUrl, provider: name }, {})).toMatchObject({ apiKey: "", baseUrl: "" });
  });

  it("恢复同版本备份后保留创作偏好，并过滤停用连接、配音和自定义模型", () => {
    const base = useSettingsStore.getState();
    const config = { enabled: true, apiKey: "sample" };
    const merged = restoreActiveSettings({
      providers: { "atlas-cloud": config, "fal-ai": config, replicate: config, alibaba: config },
      llm: { ...base.llm, provider: "Atlas Cloud", apiKey: "sample" },
      tts: { ...base.tts, provider: "falai", ...config },
      defaultAspectRatio: "16:9",
      customModels: [{ id: "old", modelId: "alias", provider: "replicate", name: "Old", mediaType: "video" }],
      defaultVideoModel: "old",
    }, base);
    expect(merged.providers.alibaba).toEqual(config);
    expect(Object.keys(merged.providers).some(name => retiredProvider(name))).toBe(false);
    expect(merged.llm.apiKey).toBe("");
    expect(merged.tts.enabled).toBe(false);
    expect(merged.customModels).toEqual([]);
    expect(merged.defaultVideoModel).toBe("");
    expect(merged.defaultAspectRatio).toBe("16:9");
  });

  it("保留八家 Shop 平台与本地配音，避免按相似字串误删", () => {
    expect(Object.keys(aiProviders).sort()).toEqual(["claude","deepseek","doubao","gemini","minimax","openai","qwen","sand"]);
    expect(TTS_PROVIDERS.map(p => p.value)).toEqual(["openai", "minimax", "kitten"]);
    expect(retiredProvider("alibaba", "https://example.com/fal.run")).toBe(false);
  });
});
