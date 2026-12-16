// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { POST } from "@/app/api/shop/route";
import { commerceDir, store, workspace } from "./store";

const dir = mkdtempSync(join(tmpdir(), "shop-library-test-"));
let png: File;
beforeAll(() => {
  vi.stubEnv("APP_DATA_DIR", dir);
  png = new File([new Uint8Array(execFileSync(ffmpegBin(), ["-v","error","-f","lavfi","-i","color=white:s=32x32",
    "-frames:v","1","-c:v","png","-f","image2pipe","pipe:1"]))], "商品.png", { type: "image/png" });
});
afterAll(() => { store().close(); vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

async function post(body: FormData | Record<string, string>) {
  const form = body instanceof FormData;
  const req = new Request("http://localhost/api/shop", {
    method: "POST", headers: { host: "localhost", origin: "http://localhost", ...(!form && { "content-type":"application/json" }) },
    body: form ? body : JSON.stringify(body),
  });
  if (form) req.headers.set("content-length", String((await req.clone().arrayBuffer()).byteLength));
  return POST(req);
}

function dossier(sku: string, files: File[], id?: string) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ action:"dossier", sku, name:sku, facts:"白色", category:"general",
    audience:"", claims:"", evidence:"", guardrails:"" })) form.set(key, value);
  if (id) form.set("id", id);
  for (const file of files) form.append("photos", file);
  return form;
}

it("saves local originals with a new SKU, then appends to the same product", async () => {
  const response = await post(dossier("BOX", [png, png]));
  expect(response.ok).toBe(true);
  const { id } = await response.json();
  expect((await post(dossier("BOX", [png], id))).ok).toBe(true);
  const { assets, dossiers } = workspace();
  expect(dossiers.filter(d => d.sku === "BOX")).toHaveLength(1);
  expect(assets.filter(a => a.skuId === id && a.role === "product" && !a.imageKind)).toHaveLength(3);
});

it("rolls back malformed images, duplicate SKUs and excess files without orphaning photos", async () => {
  const path = join(commerceDir(), "assets");
  const current = await post(dossier("ROLLBACK", [png]));
  const { id } = await current.json();
  const before = readdirSync(path);
  const invalid = new File(["invalid"], "bad.png");
  for (const form of [dossier("BAD", [png, invalid]), dossier("EDIT", [png, invalid], id),
    dossier("ROLLBACK", [png]), dossier("COUNT", Array(9).fill(png))]) {
    expect((await post(form)).ok).toBe(false);
    expect(readdirSync(path)).toEqual(before);
  }
  expect(workspace().dossiers.find(d => d.id === id)?.sku).toBe("ROLLBACK");
  expect(workspace().dossiers.some(d => ["BAD", "COUNT"].includes(d.sku))).toBe(false);
});

it("stores one reusable role per shared portrait without changing a linked account or a product-specific asset", async () => {
  const form = new FormData();
  form.set("role", "presenter");
  form.set("file", png);
  form.set("persona", "主持人");
  const { id } = await (await post(form)).json();
  expect(workspace().assets.find(a => a.id === id)?.persona).toBe("主持人");
  store().prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("host","账号","general","US","中文","自然",0);
  store().prepare("INSERT INTO account_profiles VALUES (?,?)").run("host", JSON.stringify({ presenterAssetId:id, presenter:"原人设" }));
  expect((await post({ action:"presenter-profile", id, persona:"新角色" })).ok).toBe(true);
  expect(workspace().accounts.find(a => a.id === "host")?.profile?.presenter).toBe("原人设");
  expect(workspace().assets.filter(a => a.id === id && a.persona === "新角色")).toHaveLength(1);
  const sku = await (await post(dossier("HOST", [png]))).json();
  form.set("skuId", sku.id);
  const scoped = await (await post(form)).json();
  expect(scoped.skuId).toBe(sku.id);
  expect((await post({ action:"presenter-profile", id:scoped.id, persona:"禁止跨商品" })).ok).toBe(false);
});
