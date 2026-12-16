import { reserveSpend } from "./spending";
import { imageEstimate } from "./cost-estimate";
import type { MediaChoice } from "./media-catalog";
import { createMediaImage, downloadMedia, imageInput } from "./media-provider";
import { purifyWhiteBackgroundPixels } from "@/lib/vendor/image-studio/border-whiteness";
import { canSelectProjectFinal } from "@/lib/vendor/image-studio/project-finals";
import { mockProductImagePlan } from "./product-image-plan";
import { parseMarketingPlan } from "@/lib/vendor/atlas-marketing-studio/schema";
import { buildShotImageEditPrompt } from "@/lib/vendor/atlas-marketing-studio/shot-image-prompts";
import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { probeMedia } from "@/lib/media-probe";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { generateFirstImage } from "@/lib/providers/image-output";
import type { AIProvider, ImageOptions } from "@/lib/providers/types";
import { withComposeSlot } from "@/lib/video-composer/composer";
import type { Asset, Dossier } from "./compiler";
import { imageKinds, imageStyles, type ImageKind, type ImageLayout, type ImageStyle, type ProductImage } from "./product-images";
import { assetPath, commerceDir, store } from "./store";

type Candidate = ProductImage & { directory: string; file: string; requestId: string; media?: string | null };
const render = promisify(execFile);
const modelId = "shop-local-image-mock";
const pathFor = (row: Candidate) => join(commerceDir(), "image-drafts", row.directory, row.file);
const colors = { neutral: "0xE5E3DF", warm: "0xF0DFCC", cool: "0xD9E8EC" } as const;

function publicVersion(row: Candidate): ProductImage {
  return { id: row.id, skuId: row.skuId, sourceId: row.sourceId, parentId: row.parentId, kind: row.kind, planSlot: row.planSlot,
    style: row.style, layout: row.layout, brief: row.brief, prompt: row.prompt, review: row.review,
    modelChoice: row.media ? JSON.parse(row.media) : undefined, note: row.note, assetId: row.assetId, created: row.created };
}

function read(id: string) {
  const row = store().prepare("SELECT * FROM product_images WHERE id=?").get(id) as Candidate | undefined;
  if (!row) throw new Error("找不到这个图片版本");
  return row;
}

export function imageDraftPath(id: string) {
  return pathFor(read(id));
}

export function listProductImages(skuId: string) {
  return (store().prepare("SELECT * FROM product_images WHERE skuId=? ORDER BY rowid DESC").all(skuId) as Candidate[]).map(publicVersion);
}

// Same ImageOptions / ImageResult contract as ClipForge's image and edit providers.
// The mock interprets deterministic layout controls and uses only local paths.
function localImageProvider(directory: string, style: ImageStyle, layout: ImageLayout, kind: ImageKind): Pick<AIProvider, "generateImage"> {
  return {
    async generateImage(options: ImageOptions) {
      const source = options.referenceImageUrls?.[0];
      const { width = 1024, height = 1024 } = options;
      if (!source || options.mode !== "image-to-image" || options.modelId !== modelId) throw new Error("模拟制作需要本地商品图参考");
      const scale = layout === "close" ? 0.88 : kind === "main" ? 0.72 : 0.64;
      const contentWidth = 2 * Math.floor(width * scale / 2);
      const contentHeight = 2 * Math.floor(height * scale / 2);
      const color = kind === "main" ? "white" : colors[style];
      const offset = kind === "scene" ? "(oh-ih)*0.58" : "(oh-ih)/2";
      const output = join(directory, `${layout}.png`);
      await withComposeSlot(() => render(ffmpegBin(), [
        "-nostdin", "-v", "error", "-filter_threads", "1", "-filter_complex_threads", "1",
        "-i", source, "-vf", `scale=${contentWidth}:${contentHeight}:force_original_aspect_ratio=decrease,format=rgb24,pad=${width}:${height}:(ow-iw)/2:${offset}:${color},setsar=1`,
        "-frames:v", "1", "-threads", "1", "-update", "1", output,
      ], { timeout: 45_000 }));
      return { modelId, taskId: basename(directory), imageUrls: [output] };
    },
  };
}

type MakeInput = {
  accountId?: string;
  requestId: string; skuId: string; sourceId: string; parentId?: string;
  kind: ImageKind; planSlot?: string; modelChoice?: MediaChoice; style: ImageStyle; layout: ImageLayout; brief: string;
};

export async function makeProductImages(input: MakeInput) {
  const db = store();
  const existing = () => db.prepare("SELECT * FROM product_images WHERE requestId=? ORDER BY rowid").all(input.requestId) as Candidate[];
  const validateRetry = (rows: Candidate[]) => {
    if (rows.some(row => row.skuId !== input.skuId || row.sourceId !== input.sourceId ||
      row.kind !== input.kind || (row.planSlot ?? null) !== (input.planSlot ?? null) || row.style !== input.style || row.brief !== input.brief ||
      row.parentId !== (input.parentId ?? null) || (row.media ?? null) !== (input.modelChoice ? JSON.stringify(input.modelChoice) : null)) || rows[0]?.layout !== input.layout) throw new Error("图片请求编号已用于其他方案");
    return rows.map(publicVersion);
  };
  const previous = existing();
  if (previous.length) return validateRetry(previous);
  const dossier = db.prepare("SELECT * FROM dossiers WHERE id=?").get(input.skuId) as Dossier | undefined;
  const source = db.prepare("SELECT * FROM assets WHERE id=? AND skuId=? AND role='product'").get(input.sourceId, input.skuId) as Asset | undefined;
  if (!dossier || !source) throw new Error("请选择该商品自己的原图");
  const plan = input.planSlot && mockProductImagePlan(dossier).plans.find(item => item.slot === input.planSlot);
  if (input.planSlot && (!plan || (input.planSlot === "TTM01" ? input.kind !== "main" : input.kind !== "scene"))) {
    throw new Error("请选择商品策划中的对应图片位");
  }
  const parent = input.parentId ? read(input.parentId) : undefined;
  if (parent && (parent.skuId !== input.skuId || parent.kind !== input.kind || parent.sourceId !== input.sourceId || (parent.planSlot ?? null) !== (input.planSlot ?? null))) {
    throw new Error("只能编辑当前商品和用途下的版本");
  }
  let scenePrompt = "";
  if (input.kind === "scene") {
    const plan = parseMarketingPlan({
      title: dossier.name, ratio: "3:4", formatId: "product-scene", product: dossier.facts,
      character: "", scene: `${imageStyles[input.style]} · no presenter · cinematic product scene`,
      shots: [{ i: 1, shot: "Product still life in the requested environment", prompt: input.brief.trim() || "Show the real product in context." }],
    });
    scenePrompt = buildShotImageEditPrompt(plan, plan.shots[0], true, false);
  }
  const brief = [
    `为 ${dossier.name}（${dossier.sku}）制作${imageKinds[input.kind]}`,
    input.kind === "main" ? "方形，白底居中，保持商品真实，无营销叠字" : `竖版，${imageStyles[input.style]}，保留主体与包装`,
    `商品事实：${dossier.facts}`, input.brief, plan ? `${plan.prompt}
${plan.negativePrompt}` : "", scenePrompt, ...(parent ? [`编辑依据：${parent.prompt}`] : []),
  ].filter(Boolean).join("\n").slice(0, 3000);
  const base = join(commerceDir(), "image-drafts");
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(join(base, "batch-"));
  let kept = false;
  try {
    const layouts: ImageLayout[] = parent ? [input.layout] : [input.layout, input.layout === "standard" ? "close" : "standard"];
    if (input.modelChoice) reserveSpend("image:" + input.requestId, parent ? "商品图编辑" : "商品图", input, input.modelChoice,
      imageEstimate(input.modelChoice, layouts.length, parent ? 2 : 1, input.kind === "main" ? 1024 : 900, input.kind === "main" ? 1024 : 1200));
    const rows: Candidate[] = [];
    for (const layout of layouts) {
      const width = input.kind === "main" ? 1024 : 900;
      const height = input.kind === "main" ? 1024 : 1200;
      const references = parent ? [pathFor(parent), assetPath(source)] : [assetPath(source)];
      let image: string;
      if (input.modelChoice) {
        const choice = input.modelChoice;
        const href = await createMediaImage(choice, `${brief}\n构图：${layout === "close" ? "主体放大" : "完整构图"}`,
          await Promise.all(references.map(path => imageInput(choice, path))), width, height);
        if (choice.mode === "live") {
          const raw = join(directory, layout + ".input");
          await downloadMedia(choice, href, raw, "image");
          image = join(directory, layout + ".png");
          await withComposeSlot(() => render(ffmpegBin(), ["-nostdin", "-v", "error", "-protocol_whitelist", "file",
            "-i", raw, "-frames:v", "1", "-threads", "1", "-update", "1", image], { timeout: 45000 }));
          await rm(raw, { force: true });
        } else {
          if (href !== "fixture://output") throw new Error("模拟图片产物无效");
          image = await generateFirstImage(localImageProvider(directory, input.style, layout, input.kind), {
            modelId, mode: "image-to-image", prompt: brief, referenceImageUrls: references, width, height,
          });
        }
      } else image = await generateFirstImage(localImageProvider(directory, input.style, layout, input.kind), {
        modelId, mode: "image-to-image", prompt: brief,
        referenceImageUrls: [assetPath(source), ...(parent ? [pathFor(parent)] : [])],
        width: input.kind === "main" ? 1024 : 900, height: input.kind === "main" ? 1024 : 1200,
      });
      rows.push({ id: crypto.randomUUID(), requestId: input.requestId, skuId: input.skuId, sourceId: source.id, parentId: parent?.id ?? null,
        kind: input.kind, planSlot: input.planSlot ?? null, style: input.style, layout, brief: input.brief, prompt: brief,
        directory: basename(directory), file: basename(image), media: input.modelChoice ? JSON.stringify(input.modelChoice) : null,
        review: "pending", note: "", assetId: null, created: Date.now() });
    }
    const outcome = db.transaction(() => {
      const retry = existing();
      if (retry.length) return { versions: validateRetry(retry), inserted: false };
      rows.forEach(insertImage);
      return { versions: rows.map(publicVersion), inserted: true };
    }).immediate();
    kept = outcome.inserted;
    return outcome.versions;
  } finally {
    if (!kept) await rm(directory, { recursive: true, force: true });
  }
}

export function reviewProductImage(id: string, decision: "approved" | "rejected", note: string) {
  const db = store();
  return db.transaction(() => {
    const row = read(id);
    if (row.assetId) throw new Error("这张图已入库。可编辑成新版本后再审核");
    db.prepare("UPDATE product_images SET review=?,note=? WHERE id=?").run(decision, note, id);
    return publicVersion({ ...row, review: decision, note });
  }).immediate();
}

export function saveProductImage(id: string) {
  const db = store();
  return db.transaction(() => {
    const row = read(id);
    if (row.assetId) return publicVersion(row);
    if (row.review !== "approved") throw new Error("请先审核通过这个版本");
    if (row.planSlot && !db.prepare("SELECT 1 FROM product_image_finals WHERE skuId=? AND slot=? AND imageId=?")
      .get(row.skuId, row.planSlot, row.id)) throw new Error("先将该版本选为这个图片位的定稿");
    const asset: Asset = { id, name: `${row.modelChoice?.mode === "live" || row.media && JSON.parse(row.media).mode === "live" ? "" : "模拟"}${imageKinds[row.kind]} · ${id.slice(0, 8)}`, skuId: row.skuId,
      role: row.kind === "main" ? "product" : "scene", extension: "png", mime: "image/png" };
    const output = assetPath(asset);
    mkdirSync(dirname(output), { recursive: true });
    copyFileSync(pathFor(row), output);
    db.prepare("INSERT INTO assets VALUES (@id,@name,@role,@skuId,@extension,@mime)").run(asset);
    db.prepare("INSERT INTO asset_tags VALUES (?,?)").run(id, row.kind === "main" ? "front" : "location");
    db.prepare("UPDATE product_images SET assetId=? WHERE id=?").run(id, id);
    return publicVersion({ ...row, assetId: id });
  }).immediate();
}


function insertImage(row: Candidate) {
  store().prepare(`INSERT INTO product_images (id,requestId,skuId,sourceId,parentId,kind,style,layout,brief,prompt,directory,file,review,note,assetId,created,planSlot,media)
    VALUES (@id,@requestId,@skuId,@sourceId,@parentId,@kind,@style,@layout,@brief,@prompt,@directory,@file,@review,@note,@assetId,@created,@planSlot,@media)`).run({ ...row, media: row.media ?? null });
}

export function productImagePlanFor(skuId: string) {
  const dossier = store().prepare("SELECT * FROM dossiers WHERE id=?").get(skuId) as Dossier | undefined;
  if (!dossier) throw new Error("请选择商品");
  return mockProductImagePlan(dossier);
}

export function productImageFinals(skuId: string) {
  const rows = store().prepare("SELECT slot,imageId FROM product_image_finals WHERE skuId=?").all(skuId) as { slot: string; imageId: string }[];
  return Object.fromEntries(rows.map(item => [item.slot, item.imageId]));
}

export function selectProductImageFinal(skuId: string, id: string, selected: boolean) {
  const db = store();
  return db.transaction(() => {
    const row = read(id);
    const slot = row.planSlot ?? row.kind;
    if (!canSelectProjectFinal({ id: skuId }, {
      category: { projectId: row.skuId, projectSlotId: slot }, outputImages: [row.id], status: "done",
    }, id)) throw new Error("只能选择当前商品的图片做定稿");
    if (selected) {
      db.prepare(`INSERT INTO product_image_finals VALUES (?,?,?)
        ON CONFLICT(skuId,slot) DO UPDATE SET imageId=excluded.imageId`).run(skuId, slot, id);
    } else {
      db.prepare("DELETE FROM product_image_finals WHERE skuId=? AND slot=? AND imageId=?").run(skuId, slot, id);
    }
    return productImageFinals(skuId);
  }).immediate();
}

export async function purifyProductImage(id: string) {
  const original = read(id);
  if (original.kind !== "main") throw new Error("白底提纯只用于白底主图");
  const file = pathFor(original);
  const { width, height } = await probeMedia(file);
  if (!width || !height || width * height > 2_000_000) throw new Error("图片尺寸不适合本地白底提纯");
  const pixels = await withComposeSlot(() => render(ffmpegBin(), [
    "-nostdin", "-v", "error", "-i", file, "-frames:v", "1", "-threads", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-",
  ], { encoding: "buffer", maxBuffer: 9_000_000, timeout: 30_000 }));
  const { rgba, modifiedPixels } = purifyWhiteBackgroundPixels(new Uint8ClampedArray(pixels.stdout), width, height);
  if (!modifiedPixels) return { modifiedPixels, version: null };
  const directory = await mkdtemp(join(commerceDir(), "image-drafts", "purified-"));
  const idNew = crypto.randomUUID();
  const raw = join(directory, "pixels.rgba");
  try {
    await writeFile(raw, rgba);
    await withComposeSlot(() => render(ffmpegBin(), [
      "-nostdin", "-v", "error", "-f", "rawvideo", "-pixel_format", "rgba", "-video_size", `${width}x${height}`,
      "-i", raw, "-frames:v", "1", "-threads", "1", "-update", "1", join(directory, "white.png"),
    ], { timeout: 30_000 }));
    await rm(raw, { force: true });
    const row: Candidate = { ...original, id: idNew, requestId: idNew, parentId: id,
      directory: basename(directory), file: "white.png", note: "", review: "pending", assetId: null, created: Date.now() };
    insertImage(row);
    return { modifiedPixels, version: publicVersion(row) };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
