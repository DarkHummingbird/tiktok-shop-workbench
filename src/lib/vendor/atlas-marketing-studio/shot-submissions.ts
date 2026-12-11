/* AtlasCloudAI/atlas-marketing-studio @ 18ec178, workflow.ts. MIT.
   The only transport change is injecting submitRawGen instead of importing the cloud client. */
export const SHOT_IMAGE_MODEL = process.env.MK_SHOT_IMAGE_MODEL || 'google/nano-banana-2/text-to-image';
export const SHOT_IMAGE_EDIT_MODEL = process.env.MK_SHOT_IMAGE_EDIT_MODEL || 'google/nano-banana/edit';
export const SHOT_VIDEO_MODEL = process.env.MK_SHOT_VIDEO_MODEL || 'bytedance/seedance-2.0/image-to-video';

const VIDEO_RATIOS = new Set(['9:16', '16:9', '1:1', '4:3', '3:4', '21:9', 'adaptive']);
const VIDEO_RESOLUTIONS = new Set(['480p', '720p', '720p-SR', '1080p', '1080p-SR', '1440p-SR', '4k']);
const VIDEO_DURATIONS = new Set([-1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

export function normalizeVideoRatio(v: unknown): string {
  return typeof v === 'string' && VIDEO_RATIOS.has(v) ? v : '9:16';
}
export function normalizeVideoResolution(v: unknown): string {
  return typeof v === 'string' && VIDEO_RESOLUTIONS.has(v) ? v : '720p';
}
export function normalizeVideoDuration(v: unknown): number {
  const n = Number(v);
  return VIDEO_DURATIONS.has(n) ? n : 15;
}

export function bindAtlasShotSubmissions<T>(submitRawGen: (operation: "generateImage" | "generateVideo", payload: Record<string, unknown>) => Promise<T>) {
/** nano-banana 出图:有参考图走 edit(吃真图),无则 text-to-image */
async function submitShotImage(prompt: string, ratio: string, refImages?: string[]) {
  const imgs = (refImages || []).filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 4);
  if (imgs.length) {
    // ⚠️ nano-banana-2/edit 的比例参数名是 image_size(值如 '9:16'),不是 aspect_ratio。
    // 传 aspect_ratio 或完全不传比例参数,提交都返回 200 但 GET prediction 会 400
    // "Request parameters are invalid"(drama 首帧 edit 必现;marketing 复刻靠 promptOverride 退回 t2i 才侥幸没暴露)。
    // 实测 image_size:'9:16' → completed。
    return submitRawGen('generateImage', {
      model: SHOT_IMAGE_EDIT_MODEL,
      images: imgs,
      prompt,
      image_size: ratio,
    });
  }
  return submitRawGen('generateImage', {
    model: SHOT_IMAGE_MODEL,
    prompt,
    aspect_ratio: ratio,
    resolution: '2k',
  });
}

/** Seedance 2.0 image-to-video:首帧字段用 image,可原生生成对白/音效。 */
async function submitShotVideo(
  imageUrl: string,
  prompt: string,
  opts: { ratio?: unknown; resolution?: unknown; duration?: unknown; model?: string } = {},
) {
  const model = typeof opts.model === 'string' && opts.model ? opts.model : SHOT_VIDEO_MODEL;
  const payload: Record<string, unknown> = {
    model,
    image: imageUrl,
    prompt,
  };
  if (model.includes('seedance-2.0')) {
    Object.assign(payload, {
      duration: normalizeVideoDuration(opts.duration),
      resolution: normalizeVideoResolution(opts.resolution),
      ratio: normalizeVideoRatio(opts.ratio),
      bitrate_mode: 'standard',
      generate_audio: true,
      watermark: false,
      return_last_frame: false,
    });
  }
  // 其他模型(veo3.1-fast 等):只传 model/image/prompt,原生音频 + 默认时长,不加 seedance 专属字段。
  return submitRawGen('generateVideo', payload);
}

return { submitShotImage, submitShotVideo };
}
