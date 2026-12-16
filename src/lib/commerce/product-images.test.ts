// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { imageDraftPath, listProductImages, makeProductImages, productImagePlanFor, purifyProductImage, reviewProductImage, saveProductImage, selectProductImageFinal } from "./product-image-store";
import { assetPath, store, workspace } from "./store";
import type { Asset } from "./compiler";
import { analyzeBorderWhiteness } from "@/lib/vendor/image-studio/border-whiteness";

const temp = mkdtempSync(join(tmpdir(), "shop-images-test-"));
const source: Asset = { id: "source", skuId: "sku", role: "product", name: "原图", mime: "image/png", extension: "png" };

beforeAll(() => {
  vi.stubEnv("APP_DATA_DIR", temp);
  const db = store();
  for (const id of ["sku", "other"]) {
    db.prepare("INSERT INTO dossiers VALUES (?,?,?,?,?,?,?,?,?)").run(id, id.toUpperCase(), "收纳盒", "general", "", "PP", "", "", "");
  }
  db.prepare("INSERT INTO assets VALUES (@id,@name,@role,@skuId,@extension,@mime)").run(source);
  mkdirSync(dirname(assetPath(source)), { recursive: true });
  execFileSync(ffmpegBin(), ["-v", "error", "-f", "lavfi", "-i", "color=c=orange:s=64x48",
    "-frames:v", "1", "-threads", "1", "-update", "1", assetPath(source)]);
});

afterAll(() => {
  store().close();
  vi.unstubAllEnvs();
  rmSync(temp, { recursive: true, force: true });
});

it("renders isolated versions, gates library publishing, and makes retries idempotent", async () => {
  const input = { requestId: "pair", skuId: "sku", sourceId: source.id, kind: "main" as const,
    style: "neutral" as const, layout: "standard" as const, brief: "保留原图" };
  await expect(makeProductImages({ ...input, skuId: "other" })).rejects.toThrow("商品自己的原图");

  const [left, right] = await Promise.all([makeProductImages(input), makeProductImages(input)]);
  expect(left).toEqual(right);
  expect(listProductImages("sku")).toHaveLength(2);
  expect(listProductImages("other")).toHaveLength(0);
  const [first, second] = left;
  expect(readFileSync(imageDraftPath(first.id))).not.toEqual(readFileSync(imageDraftPath(second.id)));
  expect(() => saveProductImage(first.id)).toThrow("审核通过");
  reviewProductImage(first.id, "rejected", "首图留白过大");
  expect(() => saveProductImage(first.id)).toThrow("审核通过");

  const [edited] = await makeProductImages({ ...input, requestId: "edit", parentId: first.id, layout: "close" });
  expect(edited.parentId).toBe(first.id);
  expect(edited.review).toBe("pending");
  reviewProductImage(edited.id, "approved", "");
  expect(saveProductImage(edited.id)).toEqual(saveProductImage(edited.id));
  const published = workspace().assets.filter(asset => asset.id === edited.id);
  expect(published).toEqual([expect.objectContaining({ skuId: "sku", role: "product", tag: "front", imageKind: "main" })]);
  expect(workspace().assets.find(asset => asset.id === source.id)?.imageKind).toBeNull();
  expect(readFileSync(assetPath(published[0]))).toEqual(readFileSync(imageDraftPath(edited.id)));
  expect(() => reviewProductImage(edited.id, "rejected", "不再需要")).toThrow("已入库");
});


it("uses the upstream Atlas prompt and ImageStudio white-edge detector on local images", async () => {
  const [scene] = await makeProductImages({
    requestId: "upstream-scene", skuId: "sku", sourceId: source.id, kind: "scene", style: "warm", layout: "standard", brief: "",
  });
  expect(scene.prompt).toContain("Use the EXACT product shown in the provided product image");
  expect(scene.prompt).toContain("ENGLISH 3:4");

  const [main] = await makeProductImages({
    requestId: "upstream-main", skuId: "sku", sourceId: source.id, kind: "main", style: "neutral", layout: "standard", brief: "",
  });
  const renderPixels = (id: string) => new Uint8ClampedArray(execFileSync(ffmpegBin(), [
    "-v", "error", "-i", imageDraftPath(id), "-vf", "scale=64:64", "-frames:v", "1",
    "-threads", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-",
  ]));
  expect(analyzeBorderWhiteness(renderPixels(main.id), 64, 64).status).toBe("pass");
  expect(analyzeBorderWhiteness(renderPixels(scene.id), 64, 64).status).toBe("non-white");
});

it("normalizes the six ImageStudio slots and preserves the original when selecting an edited final", async () => {
  expect(productImagePlanFor("sku").plans.map(plan => plan.slot)).toEqual(["TTM01", "TTM02", "TTM03", "TTM04", "TTM05", "TTM06"]);
  const nearWhite = { ...source, id: "near-white" };
  store().prepare("INSERT INTO assets VALUES (@id,@name,@role,@skuId,@extension,@mime)").run(nearWhite);
  execFileSync(ffmpegBin(), ["-v", "error", "-f", "lavfi", "-i", "color=c=0xEEEEEE:s=64x48",
    "-vf", "drawbox=x=20:y=12:w=24:h=24:color=red:t=fill", "-frames:v", "1", "-threads", "1", "-update", "1", assetPath(nearWhite)]);
  const [base] = await makeProductImages({ requestId: "planned", skuId: "sku", sourceId: nearWhite.id,
    kind: "main", planSlot: "TTM01", style: "neutral", layout: "standard", brief: "" });
  const before = readFileSync(imageDraftPath(base.id));
  const edited = await purifyProductImage(base.id);
  expect(edited.modifiedPixels).toBeGreaterThan(0);
  const version = edited.version!;
  expect(version).toMatchObject({ planSlot: "TTM01", parentId: base.id, review: "pending" });
  expect(readFileSync(imageDraftPath(base.id))).toEqual(before);
  expect(readFileSync(imageDraftPath(version.id))).not.toEqual(before);
  expect(() => selectProductImageFinal("other", version.id, true)).toThrow("当前商品");
  reviewProductImage(version.id, "approved", "");
  expect(() => saveProductImage(version.id)).toThrow("定稿");
  expect(selectProductImageFinal("sku", version.id, true).TTM01).toBe(version.id);
  expect(saveProductImage(version.id).assetId).toBe(version.id);
});
