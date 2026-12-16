import { assertShotReady } from "./shot-check";
import { clipFraming, type Crop } from "./clip-adjustments";
import { reserveSpend } from "./spending";
import { generationPreview, verifyPreview } from "./generation-preview";
import { shotPrompts } from "./shot-prompts";
import type { MediaChoice } from "./media-catalog";
import { createMediaImage, downloadMedia, imageInput } from "./media-provider";
import { bindAtlasShotSubmissions } from "@/lib/vendor/atlas-marketing-studio/shot-submissions";
import { execFile } from "node:child_process";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import type { Shot } from "./storyboard";
import { promisify } from "node:util";
import { ffmpegBin } from "@/lib/ffmpeg-path";
import { buildVideoFramingFilter } from "@/lib/video-framing";
import { withComposeSlot } from "@/lib/video-composer/composer";
import { isClipAsset, type Asset } from "./compiler";
import { draftSnapshot, readProduction } from "./production-store";
import { assertHandoff, timelineClipPath } from "./timeline-store";
import { promptContext, studioPath, studioStage } from "./studio-store";
import { assetPath, store } from "./store";
import { palettes, studioShot, studioSteps, voiceCues, type CastLook, type StudioShot, type StudioStep } from "./studio";

const execute = promisify(execFile);

async function ffmpeg(args: string[]) {
  await withComposeSlot(() => execute(ffmpegBin(), [
    "-nostdin", "-v", "error", "-filter_threads", "1", "-filter_complex_threads", "1", ...args,
  ], { timeout: 120_000 }));
}

// These are normalized timeline clips, already trimmed to the selected cut.
// Reverse just the final half second so that the first decoded output is the last visible frame.
export async function timelineEdge(path: string, edge: "first" | "last" | number, thumbnail = false) {
  const last = edge === "last";
  const filters = [...(thumbnail ? ["scale=360:-2"] : []), ...(last ? ["reverse"] : [])];
  const { stdout } = await withComposeSlot(() => execute(ffmpegBin(), [
    "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-threads", "1",
    ...(last ? ["-sseof", "-0.5"] : typeof edge === "number" ? ["-ss", String(edge)] : []), "-i", path, "-map", "0:v:0",
    ...(filters.length ? ["-vf", filters.join(",")] : []),
    "-frames:v", "1", "-c:v", "png", "-threads", "1", "-f", "image2pipe", "pipe:1",
  ], { encoding: "buffer", maxBuffer: 12 * 1024 * 1024, timeout: 20_000 }));
  if (!stdout.length) throw new Error("无法读取选用版本的边界画面，请检查原片");
  return stdout;
}

const videoEncode = ["-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-movflags", "+faststart"];
const audioEncode = ["-c:a", "aac", "-ac", "2", "-ar", "48000"];
const colorOf = (look?: CastLook) => look ? palettes[look.palette] : palettes.fern;

async function renderCast(cast: CastLook[], assets: Map<string, Asset>, output: string) {
  const source = cast.flatMap(look => {
    const ref = assets.get(look.ref);
    return ref ? ["-i", assetPath(ref)] : ["-f", "lavfi", "-i", `color=c=${colorOf(look)}:s=360x440`];
  });
  const cells = cast.map((look, i) =>
    `[${i}:v:0]scale=352:400:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=360:440:(ow-iw)/2:(oh-ih)/2:${colorOf(look)},setsar=1` +
    (!look.ref ? ",drawbox=x=115:y=64:w=130:h=158:color=0xf1d0af:t=fill,drawbox=x=69:y=238:w=222:h=151:color=0x20312d:t=fill,drawbox=x=145:y=117:w=18:h=13:color=0x24292a:t=fill,drawbox=x=196:y=117:w=18:h=13:color=0x24292a:t=fill,drawbox=x=154:y=172:w=52:h=7:color=0x65364a:t=fill" : "") +
    `,format=rgb24[c${i}]`);
  if (cast.length === 2) cells.push("[c0][c1]hstack=inputs=2[out]");
  await ffmpeg([...source, "-filter_complex", cells.join(";"), "-map", cast.length === 2 ? "[out]" : "[c0]",
    "-frames:v", "1", "-threads", "1", "-update", "1", output]);
}

async function renderFrame(asset: Asset, settings: StudioShot["frame"], crop: Crop | undefined, offset: number, cast: string | undefined, output: string) {
  const input = isClipAsset(asset.role)
    ? ["-protocol_whitelist", "file", "-f", "mov", "-ss", String(offset), "-i", assetPath(asset)]
    : ["-i", assetPath(asset)];
  let filter = buildVideoFramingFilter(1080, 1920, clipFraming(settings.framing, crop));
  if (cast) {
    input.push("-i", cast);
    filter += ";[1:v:0]scale=360:-2[look];[vout][look]overlay=x=48:y=48[frame]";
  }
  await ffmpeg([...input, "-filter_complex", filter, "-map", cast ? "[frame]" : "[vout]",
    "-frames:v", "1", "-threads", "1", "-update", "1", output]);
}

// Both the confirmation thumbnail and the submitted reference use the same
// offset, crop and framing. Still images are passed through without recropping.
export async function withFrameReference<T>(asset: Asset, frame: StudioShot["frame"], shot: Shot, consume: (file: string) => Promise<T>) {
  if (!isClipAsset(asset.role)) return consume(assetPath(asset));
  const temporary = join(tmpdir(), `shop-frame-${crypto.randomUUID()}.png`);
  const primary = frame.ref === shot.assetId;
  try {
    await renderFrame(asset, frame, primary ? shot.crop : undefined, primary ? shot.sourceStart ?? 0 : 0, undefined, temporary);
    return await consume(temporary);
  } finally { await rm(temporary, { force: true }); }
}

async function renderMotion(frame: string, move: StudioShot["motion"]["move"], seconds: number, output: string) {
  const frames = seconds * 24;
  const zoom = { still: "1", push: `1+0.14*on/${frames}`, pull: `1.14-0.14*on/${frames}` }[move];
  const transform = `zoompan=z='${zoom}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=${frames}:s=1080x1920:fps=24,setsar=1`;
  await ffmpeg(["-i", frame, "-vf", transform, "-frames:v", String(frames), "-an", ...videoEncode, output]);
}

/** Offline animated-preview timing signal, deliberately distinct from spoken dialogue. */
export function mockVoiceWav(settings: StudioShot["voice"], seconds: number) {
  const rate = 24000;
  const samples = rate * seconds;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (const cue of voiceCues(settings, seconds)) {
    const frequency = { warm: 175, bright: 282, gentle: 216 }[settings.tone] + cue.role * 54;
    for (let i = Math.round(cue.start * rate); i < Math.min(samples, Math.round(cue.end * rate)); i++) {
      const time = i / rate - cue.start;
      const phase = ((time % cue.tick) + cue.tick) % cue.tick;
      const envelope = Math.max(0, Math.min(1, phase / 0.025, (cue.tick * 0.64 - phase) / 0.035));
      const carrier = Math.sin(2 * Math.PI * time * frequency) + 0.27 * Math.sin(4 * Math.PI * time * frequency);
      wav.writeInt16LE(Math.round(carrier * envelope * 4900), 44 + 2 * i);
    }
  }
  return wav;
}

async function renderSync(motion: string, voice: string, settings: StudioShot, cast: CastLook[], seconds: number, output: string) {
  const x = settings.sync.anchor === "left" ? 52 : 824;
  const y = 1540;
  const strength = settings.sync.strength === "clear" ? 48 : 29;
  const n = (value: number) => value.toFixed(4);
  const box = (bx: number, by: number, width: number, height: number, color: string, enable?: string) =>
    `drawbox=x=${bx}:y=${by}:w=${width}:h=${height}:color=${color}:t=fill${enable ? `:enable='${enable}'` : ""}`;
  const filters = [
    box(x, y, 205, 202, colorOf(cast[0])),
    box(x + 24, y + 18, 157, 159, "0xf1d0af"),
    box(x + 56, y + 62, 17, 15, "0x24292a"),
    box(x + 130, y + 62, 17, 15, "0x24292a"),
    box(x + 68, y + 113, 69, 8, "0x782f4a"),
  ];
  for (const cue of voiceCues(settings.voice, seconds)) {
    if (cue.role === 1) filters.push(box(x, y + 181, 205, 21, colorOf(cast[1]), `between(t,${n(cue.start)},${n(cue.end)})`));
    const start = cue.start + settings.sync.offset;
    const end = cue.end + settings.sync.offset;
    filters.push(box(x + 75, y + 101, 55, strength, "0x57263c",
      `between(t,${n(start)},${n(end)})*lt(mod(t-(${n(start)}),${n(cue.tick)}),${n(cue.tick * 0.58)})`));
  }
  await ffmpeg(["-i", motion, "-i", voice, "-vf", filters.join(","), "-map", "0:v:0", "-map", "1:a:0",
    "-t", String(seconds), ...videoEncode, ...audioEncode, output]);
}

async function renderVendorFrame(path: string, cast: string | undefined, output: string, media: MediaChoice, prompt: string) {
  const refs = await Promise.all((cast ? [path, cast] : [path]).map(file => imageInput(media, file)));
  const href = await createMediaImage(media, prompt, refs, 1080, 1920);
  const source = output + ".input";
  try {
    if (media.mode === "live") await downloadMedia(media, href, source, "image");
    else if (href !== "fixture://output") throw new Error("模拟首帧产物无效");
    const framing = buildVideoFramingFilter(1080, 1920, { mode: "fit", positionX: 0.5, positionY: 0.5 });
    await ffmpeg(["-protocol_whitelist", "file", "-i", media.mode === "fixture" ? path : source,
      "-filter_complex", framing, "-map", "[vout]", "-frames:v", "1", "-threads", "1", "-update", "1", output]);
  } finally { await rm(source, { force: true }); }
}

export async function renderStudioStep(id: string, revision: number, step: StudioStep, shotId?: string, media?: MediaChoice, videoUrl?: string, expected?: unknown) {
  const draft = readProduction(id);
  if (revision !== draft.revision || !draft.studio) throw new Error("请先保存当前制作设置");
  const shot = step === "cast" ? undefined : draft.shots.find(item => item.id === shotId);
  if (step !== "cast" && !shot) throw new Error("镜头不存在");
  if (shot && (step === "frame" || step === "motion")) {
    assertHandoff(draft, shot);
    // Polling imports an existing result. Never apply a new submission rule retroactively.
    if (!(media && videoUrl && step === "motion")) assertShotReady(draft, shot, draftSnapshot(draft).dossier);
  }
  const context = media && shot ? promptContext(draft, shot) : undefined;
  const stage = studioStage(draft, step, shot);
  const token = crypto.randomUUID();
  const file = studioPath(id, step, token);
  const temporary = `${file}.partial.${studioSteps[step].extension}`;
  const dependency = (previous: StudioStep) => {
    const result = studioStage(draft, previous, previous === "cast" ? undefined : shot).result;
    if (!result) throw new Error(`请先模拟${studioSteps[previous].label}`);
    return studioPath(id, previous, result.token);
  };
  await mkdir(dirname(file), { recursive: true });
  try {
    if (step === "cast") {
      const assets = new Map(draftSnapshot(draft).bindings.map(asset => [asset.id, asset]));
      await renderCast(draft.studio.cast, assets, temporary);
    } else if (shot) {
      const spec = studioShot(draft, shot);
      if (step === "frame" && shot.handoff?.useTail) {
        if (media) throw new Error("续拍直接取上镜尾帧，请取消图片模型");
        await writeFile(temporary, await timelineEdge(timelineClipPath(draft.id, shot.handoff.versionId), "last"));
      } else if (step === "frame") {
        const { dossier, bindings } = draftSnapshot(draft);
        const { image, source: asset, useCast } = shotPrompts(draft, shot, dossier, bindings, media);
        if (!asset) throw new Error("首帧参考素材不存在");
        const cast = useCast ? dependency("cast") : undefined;
        if (media) {
          const generate = (path: string) => {
            const preview = generationPreview(draft, shot, "frame", media);
            verifyPreview(preview, expected);
            if (readProduction(id).revision !== revision || studioStage(draft, step, shot).signature !== stage.signature)
              throw new Error("制作输入已变化，请重新预览");
            reserveSpend("frame:" + token, "首帧", { ...draft, projectId: id }, media, preview.estimate);
            return renderVendorFrame(path, cast, temporary, media, preview.prompt);
          };
          await withFrameReference(asset, spec.frame, shot, generate);
        } else {
          const ref = `https://shop.invalid/asset/${asset.id}`;
          const refs = cast ? [ref, "https://shop.invalid/studio/cast"] : [ref];
          const atlas = bindAtlasShotSubmissions(async (operation, payload) => {
            if (operation !== "generateImage" || !Array.isArray(payload.images) ||
              payload.images[0] !== ref || payload.image_size !== "9:16") throw new Error("分镜首帧参考绑定无效");
            await renderFrame(asset, spec.frame, spec.frame.ref === shot.assetId ? shot.crop : undefined, spec.frame.ref === shot.assetId ? shot.sourceStart ?? 0 : 0,
              payload.images.includes("https://shop.invalid/studio/cast") ? cast : undefined, temporary);
          });
          await atlas.submitShotImage(image, "9:16", refs);
        }
      } else if (step === "motion") {
        const frame = dependency("frame");
        if (media && videoUrl) {
          if (media.mode === "fixture" && videoUrl === "fixture://output") {
            await renderMotion(frame, spec.motion.move, shot.seconds, temporary);
          } else {
            const raw = temporary + ".input";
            try {
              await downloadMedia(media, videoUrl, raw, "video");
              const framing = buildVideoFramingFilter(1080, 1920, { mode: "fit", positionX: 0.5, positionY: 0.5 });
              await ffmpeg(["-protocol_whitelist", "file", "-f", "mov", "-i", raw, "-filter_complex", framing + ";[vout]fps=24,tpad=stop_mode=clone:stop_duration=1[clip]",
                "-map", "[clip]", "-t", String(shot.seconds), "-an", ...videoEncode, temporary]);
            } finally { await rm(raw, { force: true }); }
          }
        } else {
          const image = "https://shop.invalid/studio/frame";
          const atlas = bindAtlasShotSubmissions(async (operation, payload) => {
            if (operation !== "generateVideo" || payload.image !== image) throw new Error("分镜视频首帧绑定无效");
            // Shop's local renderer also supports shorter shots than the cloud model.
            await renderMotion(frame, spec.motion.move, shot.seconds, temporary);
          });
          const { dossier, bindings } = draftSnapshot(draft);
          await atlas.submitShotVideo(image, shotPrompts(draft, shot, dossier, bindings).video,
            { ratio: "9:16", resolution: "1080p", duration: shot.seconds, model: "bytedance/seedance-2.0/image-to-video" });
        }
      }
      else if (step === "voice") await writeFile(temporary, mockVoiceWav(spec.voice, shot.seconds));
      else await renderSync(dependency("motion"), dependency("voice"), spec, draft.studio.cast, shot.seconds, temporary);
    }
    await rename(temporary, file);
    const db = store();
    db.transaction(() => {
      const latest = readProduction(id);
      if (shot && (step === "frame" || step === "motion")) assertHandoff(latest, shot);
      if (latest.revision !== revision || studioStage(latest, step, shot).signature !== stage.signature ||
          (context && shot && context !== promptContext(latest, shot))) {
        throw new Error("制作输入已变化，请重新预览");
      }
      db.prepare(`INSERT INTO studio_outputs (draftId,scope,step,signature,token,media) VALUES (?,?,?,?,?,?)
        ON CONFLICT(draftId,scope,step,signature) DO UPDATE SET token=excluded.token, media=excluded.media`)
        .run(id, stage.scope, step, stage.signature, token, media ? JSON.stringify({ provider: media.provider, model: media.model, mode: media.mode, context }) : null);
    }).immediate();
  } catch (error) {
    await rm(file, { force: true });
    throw error;
  } finally {
    await rm(temporary, { force: true });
  }
}
