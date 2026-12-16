import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { aiProviders, type ShopAIProvider } from "./ai-catalog";
import { aiConnections, generateShopAIText, listAIModels, removeAIConnection, saveAIConnection } from "./ai-connections";

it("stores eight independent keys, reads account catalogs, and adapts text formats on the fixed hosts", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "shop-ai-"));
  vi.stubEnv("APP_DATA_DIR", temporary);
  const mock = vi.fn(async (input: string, options: RequestInit) => {
    const url = new URL(input);
    if (options.method === "GET") {
      if (url.hostname === "generativelanguage.googleapis.com") {
        expect(new Headers(options.headers).get("x-goog-api-key")).toBe("test-key-gemini");
        return Response.json(url.searchParams.has("pageToken")
          ? { models: [{ name: "models/gemini-b" }] }
          : { models: [{ name: "models/gemini-a" }], nextPageToken: "next" });
      }
      if (url.hostname.endsWith(".maas.aliyuncs.com")) {
        return Response.json({ success: true, output: { models: [{ model: "qwen-test" }], page_size: 100, total: 1 } });
      }
      return Response.json({ data: [{ id: "verified-model" }] });
    }
    const headers = new Headers(options.headers);
    if (url.hostname === "generativelanguage.googleapis.com") {
      expect(url.pathname).toContain(":generateContent");
      return Response.json({ candidates: [{ content: { parts: [{ thought: true, text: "private" }, { text: "result" }] } }] });
    }
    if (url.hostname === "api.anthropic.com") {
      expect(headers.get("x-api-key")).toBe("test-key-claude");
      expect(url.pathname).toBe("/v1/messages");
      return Response.json({ content: [{ type: "text", text: "result" }] });
    }
    expect(headers.get("Authorization")).toMatch(/^Bearer test-key-/);
    expect(url.pathname).toMatch(/\/chat\/completions$/);
    return Response.json({ choices: [{ message: { content: "<think>ignored</think>result" } }] });
  });
  vi.stubGlobal("fetch", mock);
  try {
    for (const provider of (Object.keys(aiProviders) as ShopAIProvider[]).filter(item => !aiProviders[item].mediaOnly)) {
      await saveAIConnection(provider, "test-key-" + provider, "", provider === "qwen" ? "llm-test" : "");
      expect(await generateShopAIText(provider, "test prompt")).toEqual({ model: aiProviders[provider].defaultModel, text: "result" });
    }
    await saveAIConnection("sand", "test-key-sand", "");
    await expect(generateShopAIText("sand", "test prompt")).rejects.toThrow("仅用于视频");
    expect(await listAIModels("sand")).toEqual({ source: "presets", models: ["magi-2"] });
    expect((await aiConnections()).filter(item => item.configured)).toHaveLength(8);
    expect(JSON.stringify(await aiConnections())).not.toContain("test-key-");
    expect((await stat(join(temporary, "shop-ai-connections", "gemini.json"))).mode & 0o777).toBe(0o600);
    expect(await listAIModels("gemini")).toEqual({ source: "account", models: ["gemini-a", "gemini-b"] });
    expect(await listAIModels("deepseek")).toEqual({ source: "account", models: ["verified-model"] });
    expect(await listAIModels("openai")).toEqual({ source: "account", models: ["verified-model"] });
    expect(await listAIModels("qwen")).toEqual({ source: "account", models: ["qwen-test"] });
    expect(await listAIModels("doubao")).toEqual({ source: "account", models: ["verified-model"] });
    expect(mock.mock.calls.at(-1)?.[0]).toBe("https://ark.cn-beijing.volces.com/api/v3/models");
    expect(await listAIModels("minimax")).toEqual({ source: "account", models: ["verified-model"] });
    expect(mock.mock.calls.at(-1)?.[0]).toBe("https://api.minimax.cn/v1/models");
    mock.mockResolvedValueOnce(Response.json({data:[
      {id:"doubao-seedream-4-0-20260415",domain:"ImageGeneration"},
      {id:"doubao-seedream-4-0-260415",domain:"ImageGeneration"},
      {id:"doubao-seedance-2-6-future",domain:"VideoGeneration"}, {id:"bad id"}
    ]}));
    expect(await listAIModels("doubao")).toEqual({source:"account",models:["doubao-seedance-2-6-future","doubao-seedream-4-0-260415"],
      domains:{"doubao-seedream-4-0-260415":"ImageGeneration","doubao-seedance-2-6-future":"VideoGeneration"}});
    await saveAIConnection("gemini", "", "gemini-new");
    expect((await generateShopAIText("gemini", "new prompt")).model).toBe("gemini-new");
    await removeAIConnection("gemini");
    await expect(listAIModels("gemini")).rejects.toThrow("先保存");
    mock.mockResolvedValueOnce(new Response("test-key-claude", { status: 401 }));
    await expect(listAIModels("claude")).rejects.toThrow("请核对 API Key");
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(temporary, { recursive: true, force: true });
  }
});
