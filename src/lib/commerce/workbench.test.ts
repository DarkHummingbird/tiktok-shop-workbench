// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { compilePrompt } from "./compiler";
import { stepJob } from "./jobs";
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

  it("rejects retired submissions even with legacy environment settings", () => {
    expect(() => createBatch(brief, "paid", "atlas", 120)).toThrow("仅支持本地模拟");
    expect(() => createBatch(brief, "misquoted", "mock", 100)).toThrow("费用已变化");
    expect(store().prepare("SELECT id FROM jobs").all()).toHaveLength(0);
  });

  it("keeps mock submissions idempotent, free and immutable", () => {
    const ids = createBatch(brief, "same-submit", "mock", 0);
    expect(createBatch(brief, "same-submit", "mock", 0)).toEqual(ids);
    expect(ids).toHaveLength(2);
    expect(workspace().accounts.find(account => account.id === "food")?.committed).toBe(0);
    store().prepare("UPDATE dossiers SET facts='Edited' WHERE id='sample'").run();
    expect(readJob(ids[0]).snapshot.dossier.facts).toBe("Contains oats");
  });

  it("isolates account limits from profile edits and rejects a stale budget", async () => {
    const { POST } = await import("@/app/api/shop/route");
    const post = (body: object) => POST(new Request("http://localhost/api/shop", { method: "POST",
      headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json" },
      body: JSON.stringify(body) }));
    const account = { action: "account", id: "budget-check", name: "@two", market: "US", language: "中文",
      category: "general", voice: "轻松", positioning: "", presenter: "店长", strategy: "展示", style: "清晰",
      seconds: 30, cap: 1000, jobCap: 300 };
    const limits = { action: "account-budget", id: account.id, previousCap: 1000, previousJobCap: 300, cap: 2000, jobCap: 500 };
    expect((await post(account)).ok).toBe(true);
    expect((await post(limits)).ok).toBe(true);
    const current = () => workspace().accounts.find(item => item.id === account.id);
    expect(current()).toMatchObject({ cap: 2000, profile: { jobCap: 500, presenter: "店长", seconds: 30 } });
    expect((await post({ ...limits, cap: 1 })).ok).toBe(false);
    expect((await post({ ...account, keepBudget: true, voice: "干练" })).ok).toBe(true);
    expect(current()).toMatchObject({ cap: 2000, voice: "干练", profile: { jobCap: 500 } });
    // Old limits (2000 and 500 USD cents) are displayed in yuan before the first edit.
    const cny = { action: "account-budget", id: account.id, previousCapFen: 13416, previousJobCapFen: 3354, capFen: 1500, jobCapFen: 350 };
    expect((await post({ ...cny, jobCapFen: 0.1 })).ok).toBe(false);
    expect((await post(cny)).ok).toBe(true);
    expect((await post({ ...account, keepBudget: true })).ok).toBe(true);
    expect(current()).toMatchObject({ cap: 223, profile: { capFen: 1500, jobCapFen: 350, jobCap: 52 } });
    const edit = { ...cny, previousCapFen: 1500, previousJobCapFen: 350, capFen: 1499 };
    expect((await post(edit)).ok).toBe(true);
    expect((await post(edit)).ok).toBe(false);
    expect((await post({ ...limits, previousCap: 223, previousJobCap: 52 })).ok).toBe(false);
    expect(current()?.profile?.capFen).toBe(1499);
    store().prepare("DELETE FROM account_profiles WHERE id=?").run(account.id);
    store().prepare("DELETE FROM accounts WHERE id=?").run(account.id);
  });

  it("lists only approved videos for operations, including those outside the first review page", async () => {
    const [pending, approved] = createBatch(brief, "operations", "mock", 0);
    store().prepare("UPDATE jobs SET status='approved' WHERE id=?").run(approved);
    const { operationsData } = await import("./operations-store");
    expect(operationsData().approved).toEqual([{ id: approved, accountId: "food", skuId: "sample", sku: "SNK-001", title: "Sample snacks" }]);
    store().prepare("UPDATE jobs SET status='rejected' WHERE id=?").run(approved);
    expect(operationsData().approved).toEqual([]);
    expect(readJob(pending).status).not.toBe("approved");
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

  it.each(["queued", "submitting", "submitted", "uncertain"])("leaves historical %s jobs and reserves intact", async status => {
    const [id] = createBatch(brief, "legacy", "mock", 0);
    store().prepare("UPDATE jobs SET mode='atlas', status=?, quoted=60, actual=NULL, remoteId='original' WHERE id=?").run(status, id);
    const original = readJob(id);
    await expect(stepJob(id)).rejects.toThrow("已停用");
    expect(readJob(id)).toEqual(original);
    expect(workspace().accounts.find(account => account.id === "food")?.committed).toBe(60);
  });
});
