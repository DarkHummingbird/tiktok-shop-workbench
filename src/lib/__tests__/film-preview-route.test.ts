import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/project/[id]/storyboard-film/route";
import { scripts } from "@/lib/db/schema";
import { ATLAS_BASE_URL } from "@/lib/atlas-onekey";
import { FILM_FALLBACK_MODEL } from "@/lib/storyboard-film";
import { DEFAULT_VIDEO_PARAMS, filmVideoRequest } from "@/lib/gen-params";

const io = vi.hoisted(() => ({ catalog: vi.fn(), submit: vi.fn(), remote: vi.fn() }));
vi.mock("@/lib/providers/atlas-catalog", () => ({ fetchAtlasCatalog: io.catalog }));
vi.mock("@/lib/providers", () => ({ createProvider: () => ({
  submitVideoTask: io.submit, waitForTask: async () => ({ result: { videoUrls: [] } }),
}) }));
vi.mock("@/lib/ai-tasks", () => ({ recordAiTask: vi.fn(), updateAiTask: vi.fn() }));
vi.mock("@/lib/remote-image", () => ({ toRemoteUsableImage: io.remote }));
vi.mock("@/lib/db", () => ({ getDb: () => ({
  select: () => ({ from: (table: unknown) => ({ where: async () => table === scripts
    ? [{ shots: [12, 13].map((duration, i) => ({ shotId: i + 1, duration, type: "hook", description: "车站", voiceover: "" })), characters: [] }]
    : [1, 2].map(shotId => ({ shotId, filePath: "frame.png" })) }) }),
}) }));

const target = { provider: "alibaba", model: "wan3.0-video-prime", apiKey: "test-only", baseUrl: "https://example.invalid/v1" };
const options = filmVideoRequest(target, { ...DEFAULT_VIDEO_PARAMS, resolution: "1080p" });
async function call(body: Record<string, unknown>) {
  const req = new NextRequest("http://localhost/api/project/example/storyboard-film", {
    method: "POST", body: JSON.stringify({ scriptId: "script", ...(!body.dryRun && { apiKey: "test-only" }), ...body }),
  });
  const res = await POST(req, { params: Promise.resolve({ id: "example" }) });
  return { status: res.status, data: await res.json() };
}

beforeEach(() => {
  vi.clearAllMocks();
  io.catalog.mockResolvedValue([{ model: FILM_FALLBACK_MODEL, priceBase: "0.134" }]);
  io.submit.mockResolvedValue({ modelId: FILM_FALLBACK_MODEL, taskId: "mock-task" });
  io.remote.mockResolvedValue("https://example.invalid/frame.png");
});

describe("整片报价确认", () => {
  it("按提交尺寸生成确认信息，不套用已停用平台的价格", async () => {
    const normal = await call({ ...target, dryRun: true });
    const high = await call({ ...options, dryRun: true });
    expect(normal.data).toMatchObject({ model: FILM_FALLBACK_MODEL, swappedFrom: target.model, width: 720, height: 1280 });
    expect(high.data).toMatchObject({ width: 1080, height: 1920 });
    expect(normal.data.estimate).toBeUndefined();
    expect(high.data.estimate).toBeUndefined();
    expect(normal.data.previewKey).not.toBe(high.data.previewKey);
    expect(options).not.toHaveProperty("apiKey");
    expect(io.submit).not.toHaveBeenCalled();
  });

  it("自定义网关不显示官方价格，切换线路后拒绝旧确认", async () => {
    const relay = { ...options, baseUrl: "https://relay.example/api/v1", spendCapUsd: 5 };
    const preview = await call({ ...relay, dryRun: true });
    expect(preview.data.platform).toBe("relay.example");
    expect(preview.data.estimate).toBeUndefined();
    expect(io.catalog).not.toHaveBeenCalled();
    const denied = await call({ ...relay, confirmedPreviewKey: preview.data.previewKey });
    expect(denied.status).toBe(400);
    const switched = await call({ ...relay, baseUrl: "https://other.example/api/v1", confirmedPreviewKey: preview.data.previewKey, acknowledgeOverCap: true });
    expect(switched).toMatchObject({ status: 409, data: { code: "FILM_PREVIEW_CHANGED", preview: { platform: "other.example" } } });
    expect(io.remote).not.toHaveBeenCalled();
    expect(io.submit).not.toHaveBeenCalled();
  });

  it("未知价格需确认，上限有变化时重新确认，相同预览才向模拟平台提交", async () => {
    const request = { ...options, spendCapUsd: 20 };
    const first = await call({ ...request, dryRun: true });
    const capChange = await call({ ...request, spendCapUsd: 1, acknowledgeOverCap: true, confirmedPreviewKey: first.data.previewKey });
    expect(capChange.status).toBe(409);
    const denied = await call({ ...request, confirmedPreviewKey: first.data.previewKey });
    expect(denied.status).toBe(400);
    expect(io.submit).not.toHaveBeenCalled();
    await call({ ...request, confirmedPreviewKey: first.data.previewKey, acknowledgeOverCap: true });
    expect(io.submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ modelId: FILM_FALLBACK_MODEL, width: 1080, height: 1920, duration: 25 }));
  });

  it.each(["atlas-cloud", "fal-ai", "replicate"])("对旧平台 %s 不读取目录、不上传素材、不提交", async provider => {
    expect((await call({ ...target, provider, dryRun: true })).status).toBe(410);
    expect((await call({ ...target, provider, acknowledgeOverCap: true })).status).toBe(410);
    expect((await call({ ...target, baseUrl: ATLAS_BASE_URL, dryRun: true })).status).toBe(410);
    expect(io.catalog).not.toHaveBeenCalled();
    expect(io.remote).not.toHaveBeenCalled();
    expect(io.submit).not.toHaveBeenCalled();
  });

  it("单图视频适配器在免费预览阶段返回逐镜工作流", async () => {
    const res = await call({ ...options, provider: "openai", dryRun: true });
    expect(res.status).toBe(400);
    expect(io.catalog).not.toHaveBeenCalled();
    expect(io.submit).not.toHaveBeenCalled();
  });
});
