// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { POST } from "@/app/api/shop/route";
import { saveAIConnection } from "./ai-connections";
import { intakeEstimate, intakeFields, intakePrompt } from "./product-intake";
import { spending } from "./spending";
import { store, workspace } from "./store";

const root = mkdtempSync(join(tmpdir(), "shop-intake-test-"));
const provider = vi.fn<typeof fetch>();
const qwen = { provider: "qwen", model: "qwen3.8-flash", mode: "live" } as const;
const ark = { provider: "doubao", model: "doubao-seed-2-1-lite-260915" } as const;
const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMBFzFhWQAAAABJRU5ErkJggg==", "base64");
beforeAll(async () => {
  vi.stubEnv("APP_DATA_DIR", root);
  vi.stubEnv("SHOP_LIVE_MEDIA", "1");
  vi.stubGlobal("fetch", provider);
  for (const [id, cap] of [["ok", 100], ["empty", 0]]) {
    store().prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run(id,id,"food","US","中文","清晰",cap);
  }
  for (const item of [qwen, ark] as const) {
    await saveAIConnection(item.provider, "offline-example", item.model, "", undefined, [item.model]);
  }
});
beforeEach(() => { provider.mockReset(); });
afterAll(() => {
  store().close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

async function recognize(attempt: string, options: Record<string, string> = {}, file = new File([bytes], "图.png")) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    action: "recognize-new-product", accountId: "ok", confirmed: "true", attempt, ...qwen, ...options,
  })) data.set(key, value);
  data.append("file", file);
  const req = new Request("http://localhost/api/shop", { method: "POST", headers: { host: "localhost", origin: "http://localhost" }, body: data });
  req.headers.set("content-length", String((await req.clone().arrayBuffer()).byteLength));
  return POST(req);
}

it("rejects unconfirmed, unaffordable, disabled or invalid requests before dispatch", async () => {
  const rejected: Record<string, string>[] = [{ confirmed: "false" }, { accountId: "empty" }, { accountId: "missing" }, { model: "qwen3.8-max" }, { model: "qwen-image-3.0" }];
  const count = spending().length;
  for (const option of rejected) {
    expect((await recognize("blocked", option)).ok).toBe(false);
  }
  expect((await recognize("bad", {}, new File(["wrong"], "图.jpg"))).ok).toBe(false);
  vi.stubEnv("SHOP_LIVE_MEDIA", "0");
  expect((await recognize("disabled")).ok).toBe(false);
  vi.stubEnv("SHOP_LIVE_MEDIA", "1");
  expect(provider).not.toHaveBeenCalled();
  expect(spending()).toHaveLength(count);
});

it("quotes exactly the prompt sent and creates no product or asset until the operator saves", async () => {
  const text = JSON.stringify({ name: "蓝色卫衣", category: "服装", facts: "前置口袋", sku: "unsafe", claims: "材质" });
  provider.mockResolvedValueOnce(Response.json({ output: { choices: [{ message: { content: [{ text }] } }] } }));
  const result = await recognize("once");
  expect(await result.json()).toEqual({ name: "蓝色卫衣", category: "clothing", facts: "前置口袋", claims: "", evidence: "", audience: "", guardrails: "" });
  const sent = JSON.parse(String(provider.mock.calls.at(-1)?.[1]?.body));
  expect(sent.input.messages[0].content).toEqual([{ image: "data:image/png;base64," + bytes.toString("base64") }, { text: intakePrompt }]);
  expect((await recognize("once")).ok).toBe(false);
  expect(provider).toHaveBeenCalledTimes(1);
  expect(spending()[0]).toMatchObject({ accountId: "ok", skuId: "", state: "pending", estimateCny: intakeEstimate(qwen)!.upper });
  expect(workspace()).toMatchObject({ dossiers: [], assets: [] });
});

it("supports Ark JSON, retains a hold on malformed output, and never retries it automatically", async () => {
  const draft = { name: "饼干", category: "food", facts: "袋装", claims: "包装开窗", evidence: "包装正面" };
  provider.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify(draft) } }] }));
  expect(await (await recognize("ark", ark)).json()).toMatchObject(draft);
  provider.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: "untrusted" } }] }));
  const bad = await recognize("malformed", ark);
  expect(bad.ok).toBe(false);
  expect((await bad.json()).error).toContain("格式异常");
  expect(spending().find(row => row.id === "intake:malformed")?.state).toBe("pending");
  expect(provider).toHaveBeenCalledTimes(2);
  expect(workspace()).toMatchObject({ dossiers: [], assets: [] });
});

it("does not substitute guesses for missing evidence or unsupported categories", () => {
  expect(intakeFields({ name: "A", category: "unknown", claims: "无糖", facts: [""] })).toMatchObject({ category: undefined, facts: "", claims: "" });
  expect(() => intakeFields({})).toThrow("没有识别");
});
