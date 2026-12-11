import { mediaChoice } from "@/lib/commerce/media-catalog";
import { imageInput, inspectMediaImage, requireMediaConsent } from "@/lib/commerce/media-provider";
import { checkMediaVideo, queueMediaVideo, videoTasks } from "@/lib/commerce/media-video-store";
import { aiProviders } from "@/lib/commerce/ai-catalog";
import { aiConnections, listAIModels, removeAIConnection, saveAIConnection } from "@/lib/commerce/ai-connections";
import { backupStatus, backupStream, restoreBackup, selectRestore } from "@/lib/commerce/backup";

import { setArchived } from "@/lib/commerce/archive";
import { recentProjectProgress } from "@/lib/commerce/project-progress";
import { decideScriptReview, runAPIScriptReview, runScriptReview, scriptReviewHistory } from "@/lib/commerce/script-review-store";
import { imageKinds, imageLayouts, imageStyles } from "@/lib/commerce/product-images";
import { imageDraftPath, listProductImages, makeProductImages, productImageFinals, productImagePlanFor, purifyProductImage, reviewProductImage, saveProductImage, selectProductImageFinal } from "@/lib/commerce/product-image-store";
import { converseAboutShot } from "@/lib/commerce/shot-conversation";
import { skillHistory } from "@/lib/commerce/skill-history";
import { reviseAgentShot, runCreationAgent, type AgentCommand } from "@/lib/commerce/creation-agent";
import { inspectProductImage, analyzeCompetitor, checkProductFidelity } from "@/lib/commerce/visual-analysis";
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { categories, formats, isClipAsset, roles, type Asset, type Format, type Role } from "@/lib/commerce/compiler";
import { commerceDir, assetPath, createBatch, jobPath, previewBatch, readJob, store, workspace, type Brief } from "@/lib/commerce/store";
import { attachRemote, stepJob } from "@/lib/commerce/jobs";
import { ffprobeBin } from "@/lib/ffmpeg-path";
import { fileResponseStream } from "@/lib/file-response-stream";
import { parseRangeHeader } from "@/lib/http-range";

import { createVariants, listProductions, productionPreviews, queueProduction, readProduction, saveProduction, shotPath } from "@/lib/commerce/production-store";
import { productionClip, productionClipSeconds, snapshotSubtitles, renderMockShot } from "@/lib/commerce/production-render";

import { reviewChecklist } from "@/lib/commerce/review";
import { timelineCues } from "@/lib/commerce/storyboard";
import { writeClipForgeJianyingDraft } from "@/lib/jianying-export";
import { detectSceneTimes } from "@/lib/video-composer/contact-sheet";

import { metricOf, parseMetricsCsv } from "@/lib/commerce/operations";
import { operationsData, saveMetrics } from "@/lib/commerce/operations-store";

import { studioCues, studioSteps } from "@/lib/commerce/studio";
import { studioPath, studioProgress } from "@/lib/commerce/studio-store";
import { renderStudioStep } from "@/lib/commerce/studio-render";

import { createTimelineVersion } from "@/lib/commerce/timeline-render";
import { confirmTimelineVersion, readTimelineVersion, selectTimelineVersion, timelineClipPath, timelineState } from "@/lib/commerce/timeline-store";

import { assetTags } from "@/lib/commerce/planning";
import { buildCreativeProjects } from "@/lib/commerce/planning-store";

import { checkDelivery } from "@/lib/commerce/delivery-check";

const uploadLimit = 32 * 1024 * 1024;
const run = promisify(execFile);

function sameLocalRequest(request: Request) {
  const host = request.headers.get("host") ?? "";
  const origin = request.headers.get("origin");
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)
    && (!origin || origin === `http://${host}` || origin === `https://${host}`)
    && !["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "");
}

function field(value: unknown, label: string, max: number, required = true) {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) throw new Error(`${label}无效`);
  return value.trim();
}

function choice<T extends string>(value: unknown, options: Record<T, unknown>, label: string): T {
  if (typeof value !== "string" || !Object.hasOwn(options, value)) throw new Error(`${label}无效`);
  return value as T;
}
function integer(value: unknown, low: number, high: number, label: string) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < low || value > high) throw new Error(`${label}无效`);
  return value;
}
function idField(value: unknown) {
  const id = field(value, "编号", 128);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("编号无效");
  return id;
}

function briefOf(body: Record<string, unknown>): Brief {
  if (!Array.isArray(body.refs) || body.refs.length > 5 || new Set(body.refs).size !== body.refs.length) throw new Error("最多绑定 5 条不同的参考素材");
  return {
    accountId: idField(body.accountId), skuId: idField(body.skuId), refs: body.refs.map(idField),
    format: choice<Format>(body.format, formats, "创作方式"),
    duration: integer(body.duration, 4, 15, "秒数"), count: integer(body.count, 1, 3, "版本数"),
  };
}

async function upload(request: Request) {
  const declared = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(declared) || declared <= 0 || declared > uploadLimit + 8192) throw new Error("素材大小超过 32 MB 或缺少长度");
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size || file.size > uploadLimit) throw new Error("请选择 32 MB 以内的素材");
  const role = choice<Role>(form.get("role"), roles, "素材用途");
  const skuId = form.get("skuId") ? idField(form.get("skuId")) : null;
  if (role === "product" && !skuId) throw new Error("请为商品原图选择 SKU");
  const db = store();
  if (skuId && !db.prepare("SELECT 1 FROM dossiers WHERE id=?").get(skuId)) throw new Error("SKU 不存在");
  const bytes = Buffer.from(await file.arrayBuffer());
  const jpeg = bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const mp4 = bytes.subarray(4, 8).toString() === "ftyp";
  const video = role === "pacing" || isClipAsset(role);
  const voice = role === "voiceover";
  const wav = bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WAVE";
  if (voice ? !wav : video ? !mp4 : !png && !jpeg) {
    throw new Error(voice ? "配音须为 WAV" : video ? "视频素材须为 MP4" : "图片须为 PNG 或 JPEG");
  }
  const asset: Asset = {
    id: crypto.randomUUID(), name: field(String(form.get("name") || file.name), "素材名称", 180),
    role, skuId, extension: voice ? "wav" : video ? "mp4" : jpeg ? "jpg" : "png",
    mime: voice ? "audio/wav" : video ? "video/mp4" : jpeg ? "image/jpeg" : "image/png",
  };
  const path = assetPath(asset);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes, { flag: "wx" });
  try {
    const { stdout } = await run(ffprobeBin(), [
      "-v", "error", "-protocol_whitelist", "file", "-f", voice ? "wav" : video ? "mov" : jpeg ? "jpeg_pipe" : "png_pipe",
      "-show_entries", "stream=width,height,codec_type:format=duration", "-of", "json", path,
    ], { timeout: 15_000 });
    const probe = JSON.parse(stdout);
    const stream = probe.streams?.find((item: { codec_type: string }) => item.codec_type === "video");
    const duration = Number(probe.format?.duration);
    const audio = Boolean(probe.streams?.some((item: { codec_type: string }) => item.codec_type === "audio"));
    const validFrame = stream && stream.width >= 2 && stream.height >= 2 && stream.width <= 8192 && stream.height <= 8192;
    if (voice ? (!audio || !(duration > 0 && duration <= 120)) :
        (!validFrame || (video && !(duration > 0 && duration <= (isClipAsset(role) ? 120 : 15))))) {
      throw new Error("素材无效。节奏视频限 15 秒，实拍视频和配音限 120 秒");
    }
    db.transaction(() => {
      db.prepare("INSERT INTO assets VALUES (@id,@name,@role,@skuId,@extension,@mime)").run(asset);
      if (form.get("tag")) db.prepare("INSERT INTO asset_tags VALUES (?,?)").run(asset.id, choice(form.get("tag"), assetTags, "素材标签"));
      if (video || voice) db.prepare("INSERT INTO asset_probes VALUES (?,?,?)").run(asset.id, duration, Number(audio));
    })();
    return asset;
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
}

async function serve(request: Request, path: string, type: string, name?: string) {
  const { size } = await stat(path);
  const rawRange = request.headers.get("range");
  const range = parseRangeHeader(rawRange, size);
  if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const headers: Record<string, string> = {
    "Content-Type": type, "Content-Length": String(range ? range.end - range.start + 1 : size),
    "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
  };
  if (range) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
  if (name) headers["Content-Disposition"] = `attachment; filename="${name}"`;
  return new Response(fileResponseStream(path, range ?? undefined), { status: range ? 206 : 200, headers });
}

export async function GET(request: Request) {
  if (!sameLocalRequest(request)) return new Response("Local workbench only", { status: 403 });
  const query = new URL(request.url).searchParams;
  try {
    const mediaProject = query.get("mediaVideoTasks");
    if (mediaProject) return Response.json(videoTasks(idField(mediaProject)));
    if (query.has("mediaSettings")) return Response.json({ liveEnabled: process.env.SHOP_LIVE_MEDIA === "1", connections: await aiConnections() });
    const scriptReviewScope = query.get("scriptReviews");
    if (scriptReviewScope) return Response.json(scriptReviewHistory(idField(scriptReviewScope)));
    const planScope = query.get("productImagePlan");
    if (planScope) return Response.json(productImagePlanFor(idField(planScope)));
    const finalScope = query.get("productImageFinals");
    if (finalScope) return Response.json(productImageFinals(idField(finalScope)));
    const imageScope = query.get("productImages");
    if (imageScope) return Response.json(listProductImages(idField(imageScope)));
    const imageVersion = query.get("imageVersion");
    if (imageVersion) return await serve(request, imageDraftPath(idField(imageVersion)), "image/png");
    const scope = query.get("skillRuns");
    if (scope) return Response.json(skillHistory(idField(scope)));
    const shotId = query.get("shot");
    const draftId = query.get("draft");
    const timelineVersion = query.get("timelineVersion");
    if (timelineVersion && draftId) {
      const id = idField(draftId);
      const version = readTimelineVersion(id, idField(timelineVersion));
      if (!version) return new Response(null, { status: 404 });
      return await serve(request, timelineClipPath(id, version.id), "video/mp4");
    }
    const studioToken = query.get("studio");
    if (studioToken && draftId) {
      const step = choice(query.get("step"), studioSteps, "制作阶段");
      const token = idField(studioToken);
      const id = idField(draftId);
      if (!store().prepare("SELECT 1 FROM studio_outputs WHERE draftId=? AND step=? AND token=?").get(id, step, token)) {
        return new Response(null, { status: 404 });
      }
      return await serve(request, studioPath(id, step, token), studioSteps[step].mime);
    }
    if (shotId && draftId) {
      const draft = readProduction(idField(draftId));
      if (String(draft.revision) !== query.get("revision")) return new Response(null, { status: 404 });
      const shot = draft.shots.find(item => item.id === shotId);
      if (!shot) return new Response(null, { status: 404 });
      return await serve(request, shotPath(draft, shot), "video/mp4");
    }
    if (query.has("operations")) return Response.json(operationsData());
    if (query.has("aiConnections")) return Response.json(await aiConnections(), { headers: { "Cache-Control": "no-store" } });
    if (query.has("backupStatus")) return Response.json(await backupStatus());
    if (query.has("backup")) return new Response(await backupStream(), { headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="shop-${new Date().toISOString().slice(0, 10)}.shopbackup"`,
      "Cache-Control": "no-store",
    } });
    if (query.has("projectProgress")) {
      const items = recentProjectProgress();
      if (!query.has("meta")) return Response.json(items);
      const limit = Math.max(1, Math.min(100, Number(query.get("limit")) || 100));
      const offset = Math.max(0, Number(query.get("offset")) || 0);
      return Response.json({ items: items.slice(offset, offset + limit), total: items.length, offset });
    }
    if (query.has("drafts")) return Response.json(listProductions());
    if (draftId) {
      const draft = readProduction(idField(draftId));
      return Response.json({ draft, previews: productionPreviews(draft), studio: studioProgress(draft), timeline: timelineState(draft) });
    }
    const checkId = query.get("deliveryCheck");
    if (checkId) return Response.json(await checkDelivery(readJob(idField(checkId))));
    const project = query.get("editorProject");
    if (project) {
      const job = readJob(idField(project));
      const draft = job.snapshot.production;
      if (!draft || job.status !== "approved") return new Response("请先审核通过整片", { status: 409 });
      const outDir = join(commerceDir(), "editor", job.id);
      const content = join(outDir, "draft_content.json");
      const meta = join(outDir, "draft_meta_info.json");
      try {
        await access(content);
      } catch {
        await mkdir(dirname(outDir), { recursive: true });
        const temp = await mkdtemp(join(dirname(outDir), ".editor-"));
        try {
          await writeClipForgeJianyingDraft(temp, {
        draftFoldPath: outDir,
        draftId: job.id, draftName: draft.title, fps: 24, width: 1080, height: 1920,
        clips: draft.shots.map(shot => ({ id: shot.id, path: productionClip({ ...job.snapshot, production: draft }, shot),
          durationSec: productionClipSeconds(job.snapshot, shot), width: 1080, height: 1920, hasAudio: draft.renderVersion === 2 || Boolean(job.snapshot.timelineCut), volume: 1 })),
        captions: job.snapshot.timelineCut?.captions ?? (job.snapshot.studioCut ? studioCues(draft) : timelineCues(draft.format, draft.inputs, draft.script, draft.shots)),
          });
          await rename(temp, outDir).catch(async (error: NodeJS.ErrnoException) => {
            if (error.code !== "EEXIST" && error.code !== "ENOTEMPTY") throw error;
            await access(content);
          });
        } finally {
          await rm(temp, { recursive: true, force: true });
        }
      }
      return await serve(request, query.get("file") === "meta" ? meta : content,
        "application/json", query.get("file") === "meta" ? "draft_meta_info.json" : "draft_content.json");
    }
    const subtitles = query.get("subtitles");
    if (subtitles) {
      const job = readJob(idField(subtitles));
      const download = query.has("download");
      if (download && job.status !== "approved") return new Response("请先通过审核", { status: 409 });
      if (!job.snapshot.production || !["review", "approved", "rejected"].includes(job.status)) return new Response(null, { status: 404 });
      const body = snapshotSubtitles({ ...job.snapshot, production: job.snapshot.production });
      if (!download) return new Response("WEBVTT\n\n" + body.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2"), {
        headers: { "Content-Type": "text/vtt; charset=utf-8" },
      });
      return new Response(body, { headers: {
        "Content-Type": "application/x-subrip; charset=utf-8",
        "Content-Disposition": `attachment; filename="tiktok-mock-${job.id}.srt"`,
      } });
    }
    const assetId = query.get("asset");
    const videoId = query.get("video");
    if (assetId) {
      const asset = store().prepare("SELECT * FROM assets WHERE id=?").get(idField(assetId)) as Asset | undefined;
      if (!asset) return new Response(null, { status: 404 });
      return await serve(request, assetPath(asset), asset.mime);
    }
    if (videoId) {
      const job = readJob(idField(videoId));
      const download = query.has("download");
      if (download && job.status !== "approved") return new Response("请先通过审核", { status: 409 });
      if (!["review", "approved", "rejected"].includes(job.status)) return new Response(null, { status: 404 });
      return await serve(request, jobPath(job.id), "video/mp4", download ? `tiktok-${job.snapshot.timelineCut ? "timeline" : job.mode}-${job.id}.mp4` : undefined);
    }
    const data = workspace();
    if (query.has("jobLimit")) {
      const limit = Math.max(1, Math.min(100, Number(query.get("jobLimit")) || 100));
      const offset = Math.max(0, Number(query.get("jobOffset")) || 0);
      return Response.json({ ...data, jobs: data.jobs.slice(offset, offset + limit), jobTotal: data.jobs.length, jobOffset: offset }, { headers: { "Cache-Control": "no-store" } });
    }
    if (query.has("costs")) {
      const records = data.jobs.map(({ id, accountId, mode, status, quoted, actual, remoteId, created }) =>
        ({ id, accountId, mode, status, quotedUsdCents: quoted, settledUsdCents: actual, remoteId, created }));
      return Response.json(records, { headers: { "Content-Disposition": 'attachment; filename="shop-costs.json"' } });
    }
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "操作失败";
  const failedCommand = message.startsWith("Command failed:");
  return Response.json({ error: failedCommand ? "素材无法解析，请检查文件及 FFmpeg 安装" : message.replace("UNIQUE constraint failed: dossiers.sku", "SKU 编号已存在") }, { status: 400 });
}

export async function POST(request: Request) {
  if (!sameLocalRequest(request)) return new Response("Local workbench only", { status: 403 });
  try {
    const db = store();
    const contentType = request.headers.get("content-type") ?? "";
    if (contentType === "application/x-shop-backup") {
      if (!request.headers.has("origin") || !request.body) throw new Error("请选择工作台中的备份上传入口");
      return Response.json({ id: await restoreBackup(request.body) });
    }
    if (contentType.startsWith("multipart/form-data")) {
      if (!request.headers.has("origin")) throw new Error("请选择工作台内的上传表单");
      return Response.json(await upload(request));
    }
    if (!contentType.startsWith("application/json")) throw new Error("请求格式错误");
    const body = await request.json() as Record<string, unknown>;
    switch (body.action) {
      case "make-product-images": {
        const modelChoice = mediaChoice(body.modelChoice, body.parentId ? "edit" : "image");
        requireMediaConsent(modelChoice, body.confirmed);
        return Response.json(await makeProductImages({
          requestId: idField(body.requestId), skuId: idField(body.skuId), sourceId: idField(body.sourceId),
          parentId: body.parentId ? idField(body.parentId) : undefined, planSlot: body.planSlot ? idField(body.planSlot) : undefined,
          kind: choice(body.kind, imageKinds, "图片用途"), style: choice(body.style, imageStyles, "风格"),
          layout: choice(body.layout, imageLayouts, "布局"), brief: field(body.brief, "图片要求", 600, false), modelChoice,
        }));
      }
      case "select-product-image-final":
        return Response.json(selectProductImageFinal(idField(body.skuId), idField(body.id), body.selected === true));
      case "purify-product-image":
        return Response.json(await purifyProductImage(idField(body.id)));
      case "review-product-image": {
        const decision = choice(body.decision, { approved: true, rejected: true }, "审核结果");
        if (decision === "approved" && body.checked !== true) throw new Error("请核对商品外观、比例和包装");
        return Response.json(reviewProductImage(idField(body.id), decision, field(body.note, "审核备注", 500, decision === "rejected")));
      }
      case "save-product-image":
        return Response.json(saveProductImage(idField(body.id)));
      case "save-ai-connection":
        return Response.json(await saveAIConnection(choice(body.provider, aiProviders, "厂商"),
          field(body.key, "API Key", 512, false), field(body.model, "模型 ID", 160, false), field(body.workspace ?? "", "业务空间 ID", 63, false), body.textRate));
      case "remove-ai-connection":
        await removeAIConnection(choice(body.provider, aiProviders, "厂商"));
        return Response.json({ ok: true });
      case "list-ai-models":
        return Response.json(await listAIModels(choice(body.provider, aiProviders, "厂商")));
      case "run-api-script-review":
        if (body.confirmed !== true) throw new Error("请先确认本次文字请求");
        return Response.json(await runAPIScriptReview(idField(body.id),
          integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "脚本版本"), choice(body.provider, aiProviders, "厂商")));
      case "run-script-review":
        return Response.json(runScriptReview(idField(body.id), integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "脚本版本")));
      case "decide-script-review": {
        if (!Array.isArray(body.selected) || body.selected.length > 16) throw new Error("改稿选项无效");
        const { review, draft } = decideScriptReview(idField(body.id), idField(body.reviewId),
          integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "脚本版本"), body.selected.map(idField));
        return Response.json({ review, draftResult: { draft, previews: productionPreviews(draft),
          studio: studioProgress(draft), timeline: timelineState(draft) } });
      }
      case "creation-agent": {
        const revision = integer(body.revision, 0, Number.MAX_SAFE_INTEGER, "对话版本");
        let command: AgentCommand;
        switch (body.command) {
          case "start": {
            if (body.refs !== undefined && (!Array.isArray(body.refs) || body.refs.length > 6 || new Set(body.refs).size !== body.refs.length)) {
              throw new Error("预选图片无效");
            }
            command = { type: "start", accountId: idField(body.accountId), skuId: idField(body.skuId), brief: field(body.text, "创作想法", 600),
              refs: Array.isArray(body.refs) ? body.refs.map(idField) : undefined };
            break;
          }
          case "resume": command = { type: "resume" }; break;
          case "route": command = { type: "route", format: choice(body.format, formats, "玩法") }; break;
          case "answer": command = { type: "answer", text: field(body.text, "补充资料", 300) }; break;
          case "confirm": command = { type: "confirm", concept: integer(body.concept, 0, 1, "创意方案") }; break;
          default: throw new Error("未知的创作助手操作");
        }
        return Response.json(runCreationAgent(idField(body.id), revision, command));
      }
      case "shot-conversation": {
        const command = choice(body.command, { resume: true, send: true, confirm: true }, "对话操作");
        const result = converseAboutShot(idField(body.id), integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本"),
          idField(body.shotId), command, integer(body.version, 0, Number.MAX_SAFE_INTEGER, "对话版本"),
          command === "send" ? field(body.text, "镜头修改指令", 600) : "");
        const draft = result.draft;
        return Response.json(draft ? { ...result, draftResult: { draft, previews: productionPreviews(draft),
          studio: studioProgress(draft), timeline: timelineState(draft) } } : result);
      }
      case "agent-shot-preview":
      case "agent-shot-apply": {
        const result = reviseAgentShot(idField(body.id), integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本"),
          idField(body.shotId), field(body.text, "镜头修改指令", 600), body.action === "agent-shot-apply");
        if (!result.draft) return Response.json(result);
        const draft = result.draft;
        return Response.json({ draft, previews: productionPreviews(draft), studio: studioProgress(draft), timeline: timelineState(draft) });
      }
      case "select-restore": {
        if (typeof body.id !== "string") throw new Error("恢复版本无效");
        await selectRestore(body.id);
        return Response.json(await backupStatus());
      }
      case "set-archive": {
        if ((body.kind !== "project" && body.kind !== "job") || typeof body.archived !== "boolean") throw new Error("归档操作无效");
        setArchived(body.kind, idField(body.id), body.archived);
        return Response.json({ ok: true });
      }
      case "account": {
        const id = body.id ? idField(body.id) : crypto.randomUUID();
        db.transaction(() => {
        db.prepare(`INSERT INTO accounts VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
          name=excluded.name,market=excluded.market,language=excluded.language,voice=excluded.voice,cap=excluded.cap`)
          .run(id, field(body.name, "账号名称", 100), choice(body.category, categories, "品类"),
            field(body.market, "市场", 60), field(body.language, "口播语言", 60), field(body.voice, "口播语气", 200),
            integer(body.cap, 0, 10_000_000, "预算"));
        if (body.positioning !== undefined) {
          const profile = Object.fromEntries(["positioning", "presenter", "style", "strategy"].map(key => [key, field(body[key], key, 250, false)]));
          const presenterAssetId = body.presenterAssetId ? idField(body.presenterAssetId) : undefined;
          if (presenterAssetId && !db.prepare("SELECT 1 FROM assets WHERE id=? AND role='presenter' AND skuId IS NULL").get(presenterAssetId)) {
            throw new Error("常用达人图片须为共享人物参考");
          }
          db.prepare("INSERT INTO account_profiles VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload")
            .run(id, JSON.stringify({ ...profile, presenterAssetId, jobCap: integer(body.jobCap ?? 0, 0, 10_000_000, "单条上限"), seconds: integer(body.seconds, 3, 90, "默认时长") }));
        }
        }).immediate();
        return Response.json({ id });
      }
      case "dossier": {
        const id = body.id ? idField(body.id) : crypto.randomUUID();
        db.prepare(`INSERT INTO dossiers VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
          sku=excluded.sku,name=excluded.name,audience=excluded.audience,
          facts=excluded.facts,claims=excluded.claims,evidence=excluded.evidence,guardrails=excluded.guardrails`)
          .run(id, field(body.sku, "SKU", 80), field(body.name, "商品名称", 120), choice(body.category, categories, "品类"),
            field(body.audience, "受众", 300, false), field(body.facts, "商品事实", 1400),
            field(body.claims, "可用卖点", 800, false), field(body.evidence, "依据", 800, false),
            field(body.guardrails, "限制", 800, false));
        return Response.json({ id });
      }
      case "tag-asset": {
        const id = idField(body.id);
        if (body.tag) db.prepare("INSERT INTO asset_tags VALUES (?,?) ON CONFLICT(id) DO UPDATE SET tag=excluded.tag")
          .run(id, choice(body.tag, assetTags, "素材标签"));
        else db.prepare("DELETE FROM asset_tags WHERE id=?").run(id);
        break;
      }
      case "creative-projects": {
        if (!Array.isArray(body.ids) || body.ids.length !== 3 || new Set(body.ids).size !== 3 ||
            !Array.isArray(body.refs) || body.refs.length > 8 || new Set(body.refs).size !== body.refs.length ||
            !Array.isArray(body.cuts) || body.cuts.length > 100 || !body.cuts.every(value => typeof value === "number" && Number.isFinite(value))) {
          throw new Error("策划输入无效");
        }
        return Response.json(buildCreativeProjects(idField(body.accountId), idField(body.skuId), body.ids.map(idField),
          body.refs.map(idField), field(body.angle, "创意方向", 240, false), body.cuts as number[]));
      }
      case "save-production": {
        const draft = saveProduction(body.draft, body.revision);
        return Response.json({ draft, previews: productionPreviews(draft), studio: studioProgress(draft), timeline: timelineState(draft) });
      }
      case "create-variants": {
        if (!Array.isArray(body.variantIds) || body.variantIds.length < 1 || body.variantIds.length > 3 ||
            new Set(body.variantIds).size !== body.variantIds.length) throw new Error("选择 1–3 个不同版本");
        return Response.json(createVariants(idField(body.id), integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本"),
          body.variantIds.map(idField)));
      }
      case "render-shot": {
        const id = idField(body.id);
        await renderMockShot(id, idField(body.shotId), integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本"));
        return Response.json({ previews: productionPreviews(readProduction(id)) });
      }
      case "queue-media-video": {
        const selected = mediaChoice(body.modelChoice, "video");
        if (!selected) throw new Error("请选择逐镜视频模型");
        requireMediaConsent(selected, body.confirmed);
        return Response.json(await queueMediaVideo(idField(body.id), idField(body.shotId),
          integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本"), idField(body.requestId), selected, body.videoSpec));
      }
      case "check-media-video": {
        const id = idField(body.id);
        const task = await checkMediaVideo(id, idField(body.taskId));
        return Response.json({ task, progress: studioProgress(readProduction(id)) });
      }
      case "render-studio": {
        const id = idField(body.id);
        const step = choice(body.step, studioSteps, "制作阶段");
        if (body.modelChoice && step !== "frame") throw new Error("请选择首帧图片或从分镜卡片提交视频任务");
        const modelChoice = mediaChoice(body.modelChoice, "edit");
        requireMediaConsent(modelChoice, body.confirmed);
        await renderStudioStep(id, integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本"),
          step, step === "cast" ? undefined : idField(body.shotId), modelChoice);
        return Response.json(studioProgress(readProduction(id)));
      }
      case "create-timeline-version": {
        const id = idField(body.id);
        const version = await createTimelineVersion(id, integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本"),
          idField(body.shotId), idField(body.versionId), body);
        return Response.json({ version, timeline: timelineState(readProduction(id)) });
      }
      case "confirm-timeline-version": {
        const draft = readProduction(idField(body.id));
        if (draft.revision !== integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本")) throw new Error("草稿有更新，请重新打开");
        confirmTimelineVersion(draft, idField(body.shotId), idField(body.versionId));
        return Response.json(timelineState(draft));
      }
      case "select-timeline-version": {
        const draft = readProduction(idField(body.id));
        if (draft.revision !== integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本")) throw new Error("草稿有更新，请重新打开");
        selectTimelineVersion(draft, idField(body.shotId), body.rollback === true ? undefined : idField(body.versionId));
        return Response.json(timelineState(draft));
      }
      case "assemble-production": {
        const id = queueProduction(idField(body.id), integer(body.revision, 1, Number.MAX_SAFE_INTEGER, "版本"), body.timeline === true ? "timeline" : body.studio === true);
        return Response.json(await stepJob(id));
      }
      case "preview":
        return Response.json(previewBatch(briefOf(body)));
      case "batch":
        return Response.json(createBatch(briefOf(body), idField(body.batchId),
          choice(body.mode, { mock: true, atlas: true }, "生成模式"), integer(body.confirmedTotal, 0, 10_000_000, "费用")));
      case "step":
        return Response.json(await stepJob(idField(body.id), body.allowPaid === true));
      case "attach":
        attachRemote(idField(body.id), idField(body.remoteId));
        break;
      case "save-metric":
        saveMetrics([metricOf(body)]);
        break;
      case "import-metrics":
        saveMetrics(parseMetricsCsv(field(body.csv, "数据 CSV", 180_000)));
        break;
      case "save-comments":
        db.prepare("INSERT INTO product_research VALUES (?,?) ON CONFLICT(skuId) DO UPDATE SET comments=excluded.comments")
          .run(idField(body.skuId), field(body.comments, "评论", 50_000, false));
        break;
      case "recognize-product-image": {
        const asset = db.prepare("SELECT * FROM assets WHERE id=? AND role='product'").get(idField(body.id)) as Asset | undefined;
        const dossier = asset?.skuId && db.prepare("SELECT category FROM dossiers WHERE id=?").get(asset.skuId) as { category: keyof typeof categories } | undefined;
        if (!asset || !dossier) throw new Error("请选择绑定 SKU 的商品原图");
        const modelChoice = mediaChoice(body.modelChoice, "vision");
        requireMediaConsent(modelChoice, body.confirmed);
        const result = await inspectProductImage(asset, dossier.category);
        if (!modelChoice) return Response.json(result);
        const semantic = await inspectMediaImage(modelChoice, await imageInput(modelChoice, assetPath(asset)), result.semantic.map(item => item.label));
        return Response.json({ ...result, semantic, modelChoice });
      }
      case "analyze-competitor": {
        const asset = db.prepare("SELECT * FROM assets WHERE id=? AND role='pacing'").get(idField(body.id)) as Asset | undefined;
        if (!asset) throw new Error("请选择节奏参考视频");
        return Response.json(await analyzeCompetitor(asset));
      }
      case "product-fidelity": {
        const job = readJob(idField(body.id));
        const refs = job.snapshot.bindings.filter(asset => asset.role === "product" && asset.skuId === job.snapshot.dossier.id);
        if (body.refId && !refs.some(asset => asset.id === body.refId)) throw new Error("请选择此成片快照中的商品原图");
        return Response.json(await checkProductFidelity(job, body.refId ? refs.filter(asset => asset.id === body.refId) : refs.slice(0,5)));
      }
      case "reference-cuts": {
        const asset = db.prepare("SELECT * FROM assets WHERE id=? AND role='pacing'").get(idField(body.id)) as Asset | undefined;
        if (!asset) throw new Error("请选择节奏视频");
        return Response.json(await detectSceneTimes(assetPath(asset), 0.25, true));
      }
      case "review": {
        const status = choice(body.status, { approved: true, rejected: true }, "审核结果");
        const note = field(body.note, "审核备注", 1000);
        db.transaction(() => {
          const job = readJob(idField(body.id));
          const checks = Object.keys(reviewChecklist(job.snapshot.dossier.category));
          const required = job.snapshot.production && status === "approved";
          if (required && (!Array.isArray(body.checks) || !checks.every(key => (body.checks as unknown[]).includes(key)))) {
            throw new Error("请逐项确认审核清单");
          }
          const result = db.prepare("UPDATE jobs SET status=?, note=?, updated=? WHERE id=? AND status IN ('review','approved','rejected')")
            .run(status, note, Date.now(), job.id);
          if (!result.changes) throw new Error("任务尚不可审核");
          if (required) db.prepare("INSERT INTO job_reviews VALUES (?,?) ON CONFLICT(id) DO UPDATE SET checks=excluded.checks")
            .run(job.id, JSON.stringify(checks));
        }).immediate();
        break;
      }
      case "cancel": {
        const result = db.prepare(`UPDATE jobs SET status='failed',actual=0,error='已取消',updated=?
          WHERE id=? AND mode='atlas' AND status='queued'`).run(Date.now(), idField(body.id));
        if (!result.changes) throw new Error("只能取消尚未提交的 Atlas 任务");
        break;
      }
      case "settle": {
        const result = db.prepare(`UPDATE jobs SET actual=? WHERE id=? AND mode='atlas'
          AND status IN ('review','approved','rejected','failed') AND remoteId IS NOT NULL`)
          .run(integer(body.actual, 0, 10_000_000, "实付金额"), idField(body.id));
        if (!result.changes) throw new Error("须在远程任务结束后录入账单金额");
        break;
      }
      default:
        throw new Error("未知操作");
    }
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
