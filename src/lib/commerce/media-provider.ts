import { readFile, stat, writeFile } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { createWriteStream } from "node:fs";
import { requestedVideoSeconds, seedreamSize } from "./cost-estimate";
import { readAIConnection } from "./ai-connections";
import { mediaChoice, videoGenerationSpec, type MediaChoice, type MediaUse, type VideoGenerationSpec } from "./media-catalog";

type Reply = {
  error?: unknown; code?: unknown; status?: string; id?: string;
  output?: {
    choices?: { message?: { content?: { image?: string; text?: string }[] } }[];
    task_id?: string; task_status?: string; video_url?: string;
  };
  choices?: { message?: { content?: string } }[];
  data?: { url?: string }[];
  content?: { video_url?: string };
  usage?: { duration?: number; output_video_duration?: number; SR?: number | string; completion_tokens?: number; served_model?: string };
};
export type MediaVideoUsage = Reply["usage"];
type Fixture = () => Reply;

export function requireMediaConsent(choice: MediaChoice | undefined, confirmed: unknown) {
  if (choice?.mode === "live" && (process.env.SHOP_LIVE_MEDIA !== "1" || confirmed !== true)) {
    throw new Error("真实媒体生成未授权。请使用模拟回包，或由维护人员开启真实媒体并逐次确认。");
  }
}

// Guard new submissions before reservations. Do not block GETs for in-flight tasks.
export async function checkMediaSelection(value: unknown, use: MediaUse) {
  const choice = mediaChoice(value, use);
  if (!choice) return;
  const config = await readAIConnection(choice.provider);
  if (use === "vision" && choice.mode === "live" && !config?.key) throw new Error("请在 API 与模型中保存该平台的 Key");
  if (config?.enabledModels && !config.enabledModels.includes(choice.model)) throw new Error("该模型未启用，请刷新后重新选择");
  return choice;
}

async function request(choice: MediaChoice, path: string, fixture: Fixture, body?: object, asyncTask = false): Promise<Reply> {
  if (choice.mode === "fixture") return fixture();
  if (process.env.SHOP_LIVE_MEDIA !== "1") throw new Error("真实媒体接口已停用");
  const config = await readAIConnection(choice.provider);
  if (!config?.key) throw new Error("请在 API 与模型中保存该平台的 Key");
  if (body && config.enabledModels && !config.enabledModels.includes(choice.model)) throw new Error("该模型未启用，请刷新后重新选择");
  if (choice.provider === "qwen" && choice.model.startsWith("happywan") && !config.workspace) {
    throw new Error("HappyWan 仅支持业务空间专属域名，请先保存百炼业务空间 ID");
  }
  const base = choice.provider === "qwen"
    ? config.workspace ? `https://${config.workspace}.cn-beijing.maas.aliyuncs.com/api/v1` : "https://dashscope.aliyuncs.com/api/v1"
    : choice.provider === "sand" ? "https://api.sand.ai" : "https://ark.cn-beijing.volces.com/api/v3";
  let response: Response;
  try {
    response = await fetch(base + path, {
      method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: "Bearer " + config.key, "Content-Type": "application/json",
        ...(asyncTask && choice.provider === "qwen" && { "X-DashScope-Async": "enable" }) },
      signal: AbortSignal.timeout(body ? 110_000 : 12_000), redirect: "error", cache: "no-store",
    });
  } catch {
    throw new Error("厂商请求未返回，提交结果未知。请先核对厂商记录。");
  }
  if (!response.ok) throw new Error(`厂商返回 HTTP ${response.status}，请核对 Key、模型权限和额度。`);
  const result = await response.json();
  if (result?.error || result?.code) throw new Error("厂商拒绝请求，请在控制台核对权限和请求记录");
  return result;
}

export async function imageInput(choice: MediaChoice, path: string): Promise<string> {
  if (choice.mode === "fixture") return "fixture://bound-image";
  if ((await stat(path)).size > 10 * 1024 ** 2) throw new Error("模型参考图最多 10 MB");
  const data = await readFile(path);
  const jpeg = data[0] === 255 && data[1] === 216;
  if (!jpeg && !data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    throw new Error("供应商参考图须为 PNG 或 JPEG");
  }
  return `data:image/${jpeg ? "jpeg" : "png"};base64,${data.toString("base64")}`;
}

export async function inspectMediaImage(choice: MediaChoice, image: string, labels: string[]) {
  const prompt = "逐项观察图片，只输出 JSON 对象，键如下。看不清或不能确认就填空字符串。不要编造配料、认证、材质或商品承诺。字段：" + labels.join("、");
  const simulated = JSON.stringify(Object.fromEntries(labels.map((label, i) => [label, i === 0 ? "模拟候选：画面中部可见商品主体" : ""])));
  const candidate = await visionJson(choice, image, prompt, simulated);
  return labels.map(label => ({ label, value: typeof candidate?.[label] === "string" ? candidate[label].slice(0, 180) : "" }));
}

export async function visionJson(choice: MediaChoice, image: string, prompt: string, simulated = "{}"): Promise<Record<string, unknown>> {
  const qwen = choice.provider === "qwen";
  const reply = await request(choice, qwen ? "/services/aigc/multimodal-generation/generation" : "/chat/completions",
    () => qwen ? { output: { choices: [{ message: { content: [{ text: simulated }] } }] } }
      : { choices: [{ message: { content: simulated } }] },
    qwen ? { model: choice.model, input: { messages: [{ role: "user", content: [{ image }, { text: prompt }] }] },
      parameters: { enable_thinking: false, max_tokens: 1000 } }
      : { model: choice.model, messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: image } }, { type: "text", text: prompt }] }], max_tokens: 1000, thinking: { type: "disabled" } });
  const text = qwen ? reply.output?.choices?.[0]?.message?.content?.[0]?.text : reply.choices?.[0]?.message?.content;
  if (typeof text !== "string") throw new Error("识别模型未返回文字");
  try {
    const candidate = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi, ""));
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) return candidate;
  } catch { /* Do not echo arbitrary model text into error messages. */ }
  throw new Error("识图结果格式异常，请手动填写或重新识别。");
}

export async function createMediaImage(choice: MediaChoice, prompt: string, refs: string[], width: number, height: number) {
  const qwen = choice.provider === "qwen";
  const reply = await request(choice, qwen ? "/services/aigc/multimodal-generation/generation" : "/images/generations",
    () => qwen ? { output: { choices: [{ message: { content: [{ image: "fixture://output" }] } }] } }
      : { data: [{ url: "fixture://output" }] },
    qwen ? { model: choice.model, input: { messages: [{ role: "user", content: [...refs.map(image => ({ image })), { text: prompt }] }] },
      parameters: { n: 1, size: `${width}*${height}`, watermark: false } }
      : { model: choice.model, prompt, ...(refs.length && { image: refs.length === 1 ? refs[0] : refs }),
        size: seedreamSize(choice.model, width, height), response_format: "url", watermark: false });
  const url = qwen ? reply.output?.choices?.[0]?.message?.content?.[0]?.image : reply.data?.[0]?.url;
  if (typeof url !== "string") throw new Error("供应商未返回图片");
  return url;
}

export async function submitMediaVideo(choice: MediaChoice, localId: string, prompt: string, image: string, input: VideoGenerationSpec) {
  const qwen = choice.provider === "qwen";
  const sand = choice.provider === "sand";
  const spec = videoGenerationSpec(choice, input, input.seconds);
  const duration = requestedVideoSeconds(choice.provider, spec.seconds);
  const path = qwen ? "/services/aigc/video-generation/video-synthesis"
    : sand ? "/compatible/ark/api/v3/contents/generations/tasks" : "/contents/generations/tasks";
  const happy = qwen && choice.model.startsWith("happywan");
  const result = await request(choice, path,
    () => qwen ? { output: { task_id: (happy ? "happywan-mock-" : "wan-mock-") + localId } } : { id: (sand ? "magi-mock-" : "seedance-mock-") + localId },
    qwen ? { model: choice.model, input: { prompt, media: [{ type: "first_frame", url: image }] },
      parameters: { duration, resolution: spec.resolution.toUpperCase(), ratio: "9:16", audio: false, watermark: false, ...(happy && { reference_task_type: "auto" }) } }
      : { model: choice.model, content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: image }, role: "first_frame" }],
        ratio: "9:16", resolution: spec.resolution, duration, generate_audio: false, ...(!sand && { watermark: false }) }, true);
  const id = qwen ? result.output?.task_id : result.id;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw new Error("厂商未返回可查询的视频任务号");
  return id;
}

export async function queryMediaVideo(choice: MediaChoice, remoteId: string, elapsed: number) {
  const qwen = choice.provider === "qwen";
  const path = qwen ? "/tasks/" : choice.provider === "sand" ? "/compatible/ark/api/v3/contents/generations/tasks/" : "/contents/generations/tasks/";
  const result = await request(choice, path + encodeURIComponent(remoteId),
    () => qwen
      ? { output: { task_status: elapsed < 8000 ? "RUNNING" : "SUCCEEDED", video_url: "fixture://output" } }
      : { status: elapsed < 8000 ? "running" : "succeeded", content: { video_url: "fixture://output" } });
  const status: string = String(qwen ? result.output?.task_status : result.status).toLowerCase();
  if (status === "succeeded") {
    const url = qwen ? result.output?.video_url : result.content?.video_url;
    if (typeof url !== "string") throw new Error("任务已完成，但厂商未返回视频地址");
    return { status: "ready" as const, url, usage: result.usage };
  }
  if (["failed", "canceled", "cancelled", "expired", "unknown"].includes(status)) return { status: "failed" as const };
  if (["pending", "queued", "running", "processing"].includes(status)) return { status: "running" as const };
  throw new Error("厂商返回了未知的视频任务状态");
}

export async function downloadMedia(choice: MediaChoice, href: string, output: string, kind: "image" | "video") {
  if (choice.mode !== "live") throw new Error("模拟产物应使用本地生成器");
  if (kind === "image" && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(href) && href.length < 40_000_000) {
    await writeFile(output, Buffer.from(href.slice(href.indexOf(",") + 1), "base64"));
    return;
  }
  const url = new URL(href);
  const domain = choice.provider === "qwen" ? /(^|\.)aliyuncs\.com$/
    : choice.provider === "sand" ? /(^|\.)sand\.ai$/ : /(^|\.)(volces\.com|volcengine\.com|byteimg\.com|bytecdn\.cn)$/;
  if (url.protocol !== "https:" || url.port || url.username || url.password || !domain.test(url.hostname)) throw new Error("供应商产物地址不在支持的下载域名内");
  const response = await fetch(url, { signal: AbortSignal.timeout(60000), redirect: "error" });
  const mime = response.headers.get("content-type") ?? "";
  if (!response.ok || !response.body || !(mime.startsWith(kind + "/") || mime.startsWith("application/octet-stream"))) throw new Error("无法下载供应商产物");
  let bytes = 0;
  const max = (kind === "image" ? 30 : 180) * 1024 ** 2;
  await pipeline(Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>), new Transform({ transform(chunk, _, done) {
    bytes += chunk.length;
    done(bytes > max ? new Error("供应商产物超过下载大小限制") : null, chunk);
  } }), createWriteStream(output));
}
