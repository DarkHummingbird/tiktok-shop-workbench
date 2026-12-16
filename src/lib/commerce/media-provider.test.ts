import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { saveAIConnection } from "./ai-connections";
import { mediaChoice } from "./media-catalog";
import { createMediaImage, inspectMediaImage, queryMediaVideo, requireMediaConsent, submitMediaVideo } from "./media-provider";

it("validates each media use and processes vendor fixture responses without making network requests", async () => {
  vi.stubEnv("SHOP_LIVE_MEDIA", "0");
  const fetch = vi.fn(() => { throw new Error("unexpected network request"); });
  vi.stubGlobal("fetch", fetch);
  try {
    const image = mediaChoice({ provider: "qwen", model: "qwen-image-3.0", mode: "fixture" }, "edit")!;
    expect(await createMediaImage(image, "白底商品图", ["fixture://bound-image"], 1024, 1024)).toBe("fixture://output");
    expect(() => mediaChoice(image, "video")).toThrow("当前操作");
    expect(mediaChoice({ provider: "sand", model: "magi-2", mode: "fixture" }, "video")).toMatchObject({ provider: "sand", model: "magi-2" });
    expect(() => mediaChoice({ provider: "sand", model: "magi-2", mode: "fixture" }, "image")).toThrow("当前操作");
    expect(() => requireMediaConsent({ ...image, mode: "live" }, true)).toThrow("未授权");
    const vision = mediaChoice({ provider: "qwen", model: "qwen3.8-flash", mode: "fixture" }, "vision")!;
    expect(await inspectMediaImage(vision, "fixture://bound-image", ["形态", "尺寸"]))
      .toEqual([{ label: "形态", value: "模拟候选：画面中部可见商品主体" }, { label: "尺寸", value: "" }]);
    for (const [choice, spec] of [
      [{ provider: "qwen", model: "wan3.0-video", mode: "fixture" }, { seconds: 4, resolution: "1080p" }],
      [{ provider: "qwen", model: "happywan", mode: "fixture" }, { seconds: 4, resolution: "480p" }],
      [{ provider: "doubao", model: "doubao-seedance-2-5-260628", mode: "fixture" }, { seconds: 4, resolution: "4K" }],
      [{ provider: "sand", model: "magi-2", mode: "fixture" }, { seconds: 4, resolution: "1080p" }],
    ] as const) {
      const id = await submitMediaVideo(choice, "same-local-id", "缓慢推镜", "fixture://bound-image", spec);
      expect(id).toContain("same-local-id");
      expect(await queryMediaVideo(choice, id, 0)).toEqual({ status: "running" });
      expect(await queryMediaVideo(choice, id, 9000)).toEqual({ status: "ready", url: "fixture://output" });
    }
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it("sends the selected resolution to each official video endpoint using mocked responses", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "shop-video-spec-"));
  vi.stubEnv("APP_DATA_DIR", temporary);
  vi.stubEnv("SHOP_LIVE_MEDIA", "1");
  const fetchMock = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    expect(options?.method).toBe("POST");
    return String(input).includes("aliyuncs") ? Response.json({ output: { task_id: "qwen-task" } }) : Response.json({ id: "video-task" });
  });
  vi.stubGlobal("fetch", fetchMock);
  try {
    for (const provider of ["qwen", "doubao", "sand"] as const) await saveAIConnection(provider, "test-key-" + provider, "");
    await expect(submitMediaVideo({ provider: "qwen", model: "happywan", mode: "live" }, "local-happy-denied", "推镜", "data:image/png;base64,AA==", { seconds: 5, resolution: "1080p" })).rejects.toThrow("业务空间");
    await saveAIConnection("qwen", "", "", "workspace-test");
    await submitMediaVideo({ provider: "qwen", model: "wan3.0-video", mode: "live" }, "local-qwen", "推镜", "data:image/png;base64,AA==", { seconds: 5, resolution: "1080p" });
    await submitMediaVideo({ provider: "qwen", model: "happywan", mode: "live" }, "local-happy", "推镜", "data:image/png;base64,AA==", { seconds: 5, resolution: "480p" });
    await submitMediaVideo({ provider: "doubao", model: "doubao-seedance-2-5-260628", mode: "live" }, "local-doubao", "推镜", "data:image/png;base64,AA==", { seconds: 5, resolution: "4K" });
    await submitMediaVideo({ provider: "sand", model: "magi-2", mode: "live" }, "local-sand", "推镜", "data:image/png;base64,AA==", { seconds: 5, resolution: "1080p" });
    const bodies = fetchMock.mock.calls.map(call => JSON.parse(String(call[1]?.body)));
    expect(bodies[0].parameters).toMatchObject({ duration: 5, resolution: "1080P", audio: false });
    expect(bodies[0].input.media).toEqual([{ type: "first_frame", url: "data:image/png;base64,AA==" }]);
    expect(bodies[1].parameters).toMatchObject({ duration: 5, resolution: "480P", reference_task_type: "auto" });
    expect(String(fetchMock.mock.calls[1][0])).toContain("https://workspace-test.cn-beijing.maas.aliyuncs.com/");
    expect(bodies[2]).toMatchObject({ duration: 5, resolution: "4K", ratio: "9:16", generate_audio: false });
    expect(bodies[3]).toMatchObject({ model: "magi-2", duration: 5, resolution: "1080p", ratio: "9:16", generate_audio: false });
    expect(bodies[3]).not.toHaveProperty("watermark");
    expect(String(fetchMock.mock.calls[3][0])).toBe("https://api.sand.ai/compatible/ark/api/v3/contents/generations/tasks");
    expect(fetchMock.mock.calls.every(call => new Headers(call[1]?.headers).get("Authorization")?.startsWith("Bearer test-key-"))).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(temporary, { recursive: true, force: true });
  }
});

it("keeps the three Bailian text and vision choices priced and separate from image and video", async () => {
  const { aiProviders } = await import("./ai-catalog");
  const { mediaModels } = await import("./media-catalog");
  const { builtInTextRate, textEstimate } = await import("./cost-estimate");
  const ids = ["qwen3.8-flash", "qwen3.8-max", "qwen4-max"];
  expect(aiProviders.qwen.defaultModel).toBe(ids[0]);
  expect(aiProviders.qwen.models).toEqual(ids);
  expect(mediaModels.qwen.vision).toEqual(ids);
  expect(mediaModels.qwen.image).toEqual(["qwen-image-3.0", "qwen-image-3.0-pro"]);
  expect(mediaModels.qwen.edit).toEqual(mediaModels.qwen.image);
  expect(mediaModels.qwen.video).toEqual(["wan3.0-video", "wan3.0-video-prime", "happywan", "happywan-prime"]);
  for (const [i, model] of ids.entries()) {
    const [input, output] = [[.8, 2.7], [12, 36], [10, 30]][i];
    expect(builtInTextRate("qwen", model)).toMatchObject({ currency: "CNY", input, output });
    const quote = textEstimate("qwen", model, "商品", 1000, undefined, 1)!;
    expect(quote.upper).toBeCloseTo(((34 + 2048) * input + 1000 * output) / 1e6, 8);
    const choice = mediaChoice({ provider: "qwen", model, mode: "fixture" }, "vision")!;
    expect(await inspectMediaImage(choice, "fixture://image", ["颜色"])).toHaveLength(1);
    expect(() => mediaChoice(choice, "image")).toThrow("当前操作");
  }
  expect(() => mediaChoice({ provider: "qwen", model: "qwen-vl-plus", mode: "fixture" }, "vision")).toThrow("当前操作");
  expect(builtInTextRate("qwen", "qwen-plus")).toBeDefined();
});

it("uses the selected Ark model and price, blocks removed models before charging and keeps original queries", async () => {
  const { checkMediaSelection } = await import("./media-provider");
  const { imageEstimate, videoEstimate } = await import("./cost-estimate");
  const { aiConnections } = await import("./ai-connections");
  const { mediaModels } = await import("./media-catalog");
  const temporary = await mkdtemp(join(tmpdir(), "ark-selection-"));
  const mock = vi.fn(async (url: string, options: RequestInit) => {
    if (options.method === "GET") return Response.json({status:"running"});
    return Response.json(url.endsWith("/images/generations") ? {data:[{url:"mock-img"}]} : {id:"mock-video"});
  });
  vi.stubEnv("APP_DATA_DIR", temporary);
  vi.stubEnv("SHOP_LIVE_MEDIA", "1");
  vi.stubGlobal("fetch",mock);
  try {
    const ids = [...mediaModels.doubao.image,...mediaModels.doubao.video];
    await saveAIConnection("doubao","dummy-ark-secret","","",undefined,ids);
    await expect(saveAIConnection("doubao","","","",undefined,["doubao-seedance-2-6-future"])).rejects.toThrow("尚未适配");
    const saved=(await aiConnections()).find(item=>item.provider==="doubao");
    expect(saved?.enabledModels).toEqual(ids);
    expect(JSON.stringify(saved)).not.toContain("dummy-ark-secret");
    for (const [index,model] of mediaModels.doubao.image.entries()) {
      const choice = { provider:"doubao",model,mode:"live" } as const;
      expect(imageEstimate(choice,1,2,1024,1024).upper).toBeCloseTo([.12,.20,.32,.23][index]);
      expect(await checkMediaSelection(choice,"edit")).toEqual(choice);
      await createMediaImage(choice,"test",["mock-1","mock-2"],1024,1024);
      expect(JSON.parse(String(mock.mock.calls.at(-1)?.[1].body))).toMatchObject({model,size:index===1?"2K":"1024x1024"});
    }
    for(const [index,model] of mediaModels.doubao.video.entries()) {
      const choice={provider:"doubao",model,mode:"live"} as const;
      const spec={seconds:5,resolution:"720p"} as const;
      const cost=videoEstimate(choice,spec);
      expect((cost.upper+cost.lower)/2).toBeCloseTo([2.48,4,4.97,4.97,7.56][index],2);
      if (/mini|fast|flash/.test(model)) expect(()=>videoEstimate(choice,{...spec,resolution:"1080p"})).toThrow("清晰度");
      await submitMediaVideo(choice,"t","test","mock-1",spec);
      expect(JSON.parse(String(mock.mock.calls.at(-1)?.[1].body))).toMatchObject({model,duration:5,resolution:"720p"});
    }
    await saveAIConnection("doubao","","","",undefined,[]);
    const choice={provider:"doubao",model:mediaModels.doubao.video[0],mode:"live"} as const;
    const before=mock.mock.calls.length;
    await expect(checkMediaSelection({...choice,mode:"fixture"},"video")).rejects.toThrow("未启用");
    await expect(submitMediaVideo(choice,"new","test","mock-1",{seconds:5,resolution:"720p"})).rejects.toThrow("未启用");
    expect(mock.mock.calls).toHaveLength(before);
    expect(await queryMediaVideo(choice,"mock-video",1)).toMatchObject({status:"running"});
    expect(mock.mock.calls.at(-1)?.[0]).toMatch(/tasks\/mock-video$/);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(temporary,{recursive:true,force:true});
  }
});
