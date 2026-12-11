// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AtlasCloudProvider } from "@/lib/providers/atlas-cloud";
import { compilePrompt, recoveryDelayMs } from "./compiler";
import { attachRemote, stepJob } from "./jobs";
import { createBatch, previewBatch, readJob, store, workspace } from "./store";

const brief = { accountId: "food", skuId: "sample", refs: ["product"], format: "ugc" as const, count: 2, duration: 5 };
let directory: string;

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), "clipforge-commerce-"));
  vi.stubEnv("APP_DATA_DIR", directory);
  vi.stubEnv("SHOP_ENABLE_ATLAS", "1");
  vi.stubEnv("SHOP_ATLAS_API_KEY", "test-key-only");
  vi.stubEnv("SHOP_ATLAS_CENTS_PER_SECOND", "12");
  const db = store();
  db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("food", "测试账号", "food", "US", "English", "Casual and descriptive", 0);
  db.prepare("UPDATE accounts SET cap=120 WHERE id='food'").run();
  db.prepare("INSERT INTO dossiers VALUES ('sample','SNK-001','Sample snacks','food','','Contains oats','','Label','')").run();
  db.prepare("INSERT INTO assets VALUES ('product','pack','product','sample','png','image/png')").run();
  db.prepare("INSERT INTO assets VALUES ('pacing','demo','pacing',NULL,'mp4','video/mp4')").run();
  db.prepare("INSERT INTO assets VALUES ('presenter','presenter','presenter',NULL,'png','image/png')").run();
});

beforeEach(() => {
  store().prepare("DELETE FROM jobs").run();
  store().prepare("UPDATE dossiers SET facts='Contains oats' WHERE id='sample'").run();
});

afterAll(() => {
  store().close();
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});

describe("shop workbench", () => {
  it("provides a stable non-path workspace key for local recovery isolation", () => {
    expect(workspace().workspaceKey).toMatch(/^[0-9a-f]{16}$/);
    expect(workspace().workspaceKey).toBe(workspace().workspaceKey);
    expect(workspace().workspaceKey).not.toContain(directory);
  });

  it("compiles seller facts and maps reference images and video independently", () => {
    const compiled = previewBatch({ ...brief, format: "remake", refs: ["pacing", "product", "presenter"] });
    expect(compiled[0].bindings.map(asset => asset.token)).toEqual(["@video1", "@image1", "@image2"]);
    expect(compiled[0].prompt).toContain("Contains oats");
    expect(compiled[0].prompt).toContain("allergen");
    expect(compiled[0].prompt).not.toBe(compiled[1].prompt);
    expect(() => previewBatch({ ...brief, format: "remake" })).toThrow("节奏视频");
    expect(() => compilePrompt({ ...compiled[0].account, category: "general" }, compiled[0].dossier, "ugc",
      compiled[0].bindings, 5, 1)).toThrow("品类");
  });

  it("reserves an entire batch atomically and retains immutable inputs", () => {
    expect(() => createBatch(brief, "misquoted", "atlas", 100)).toThrow("费用已变化");
    const ids = createBatch(brief, "same-submit", "atlas", 120);
    expect(createBatch(brief, "same-submit", "atlas", 120)).toEqual(ids);
    expect(() => createBatch(brief, "over-cap", "atlas", 120)).toThrow("超出账号预算");
    expect(workspace().accounts.find(account => account.id === "food")?.committed).toBe(120);
    expect(createBatch(brief, "mock-run", "mock", 0)).toHaveLength(2);
    store().prepare("UPDATE dossiers SET facts='Edited' WHERE id='sample'").run();
    expect(readJob(ids[0]).snapshot.dossier.facts).toBe("Contains oats");
  });

  it("honors a lowered budget before issuing a previously reserved request", async () => {
    const [id] = createBatch(brief, "lowered-cap", "atlas", 120);
    store().prepare("UPDATE accounts SET cap=119 WHERE id='food'").run();
    try {
      await expect(stepJob(id, true)).rejects.toThrow("预算低于占用额");
      expect(readJob(id).status).toBe("queued");
    } finally {
      store().prepare("UPDATE accounts SET cap=120 WHERE id='food'").run();
    }
  });

  it("requires confirmation and recovers an interrupted paid submission by task ID", async () => {
    const [id] = createBatch(brief, "recover", "atlas", 120);
    const job = readJob(id);
    await expect(stepJob(job.id)).rejects.toThrow("明确确认");
    store().prepare("UPDATE jobs SET status='submitting',updated=? WHERE id=?").run(Date.now() - recoveryDelayMs - 1, job.id);
    expect((await stepJob(job.id)).status).toBe("uncertain");
    expect((await stepJob(job.id, true)).status).toBe("uncertain");
    attachRemote(job.id, "provider-task-123");
    expect(readJob(job.id)).toMatchObject({ status: "submitted", remoteId: "provider-task-123", actual: null });
    expect(() => attachRemote(job.id, "provider-task-123")).toThrow("已绑定");
  });

  it("paginates review jobs and exposes project progress metadata", async () => {
    createBatch(brief, "pagination", "mock", 0);
    const { GET } = await import("@/app/api/shop/route");
    const { NextRequest } = await import("next/server");
    const first = await (await GET(new NextRequest("http://localhost/api/shop?jobLimit=1", { headers: { host: "localhost" } }))).json();
    expect(first.jobs).toHaveLength(1);
    expect(first.jobTotal).toBe(2);
    const second = await (await GET(new NextRequest("http://localhost/api/shop?jobLimit=1&jobOffset=1", { headers: { host: "localhost" } }))).json();
    expect(second.jobs).toHaveLength(1);
    expect(second.jobOffset).toBe(1);
    const progress = await (await GET(new NextRequest("http://localhost/api/shop?projectProgress=1&meta=1&limit=1", { headers: { host: "localhost" } }))).json();
    expect(progress).toMatchObject({ items: [], total: 0, offset: 0 });
  });

  it("submits the ordered Atlas reference payload once and polls the stored task ID", async () => {
    const upload = vi.spyOn(AtlasCloudProvider.prototype, "uploadLocalMedia")
      .mockImplementation(async path => `https://media.example/${path.split("/").at(-1)}`);
    const submit = vi.spyOn(AtlasCloudProvider.prototype, "submitVideoTask")
      .mockResolvedValue({ taskId: "paid-task", modelId: "test-model" });
    const poll = vi.spyOn(AtlasCloudProvider.prototype, "getTaskStatus")
      .mockResolvedValue({ taskId: "paid-task", status: "processing" });
    try {
      const [id] = createBatch({ ...brief, count: 1, format: "remake", refs: ["pacing", "product", "presenter"] },
        "adapter-test", "atlas", 60);
      expect((await stepJob(id, true)).remoteId).toBe("paid-task");
      expect(submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        mode: "video-to-video",
        referenceImageUrls: ["https://media.example/product.png", "https://media.example/presenter.png"],
        referenceVideoUrls: ["https://media.example/pacing.mp4"],
      }));
      expect((await stepJob(id)).status).toBe("submitted");
      expect(poll).toHaveBeenCalledExactlyOnceWith("paid-task");
      expect(submit).toHaveBeenCalledTimes(1);
    } finally {
      upload.mockRestore();
      submit.mockRestore();
      poll.mockRestore();
    }
  });
});
