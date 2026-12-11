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
    const vision = mediaChoice({ provider: "qwen", model: "qwen-vl-plus", mode: "fixture" }, "vision")!;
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
