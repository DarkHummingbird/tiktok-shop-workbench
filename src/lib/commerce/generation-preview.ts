import { availableYuan, ledgerFen } from "./budget";
import { assertShotReady } from "./shot-check";
import { assertHandoff } from "./timeline-store";
import { createHash } from "node:crypto";
import { costSources, imageEstimate, seedreamSize, requestedVideoSeconds, videoEstimate } from "./cost-estimate";
import { isClipAsset } from "./compiler";
import { videoGenerationSpec, type MediaChoice } from "./media-catalog";
import { promptVersion, shotPrompts } from "./shot-prompts";
import { statSync } from "node:fs";
import { studioPath, studioStage } from "./studio-store";
import { assetPath, previewBatch } from "./store";
import { spendAccount } from "./spending";
import type { Production, Shot } from "./storyboard";

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function generationPreview(draft: Production, shot: Shot, step: "frame" | "motion", choice: MediaChoice, input?: unknown, purpose: "new" | "recover" = "new") {
  assertHandoff(draft, shot);
  if (step === "frame" && shot.handoff?.useTail) throw new Error("本镜直接取上镜尾帧，无需调用图片模型");
  const { account, dossier, bindings } = previewBatch({ ...draft, duration: shot.seconds, count: 1 })[0];
  if (purpose === "new") assertShotReady(draft, shot, dossier);
  const { image, video, source, useCast } = shotPrompts(draft, shot, dossier, bindings, choice);
  const stage = studioStage(draft, step, shot);
  const spec = step === "motion" ? videoGenerationSpec(choice, input, shot.seconds) : undefined;
  if (spec && spec.seconds !== shot.seconds) throw new Error("视频时长已变化，请重新核对本镜");
  const token = spec ? studioStage(draft, "frame", shot).result!.token
    : useCast ? studioStage(draft, "cast").result!.token : undefined;
  const references = spec ? [{ id: token!, label: "本镜首帧" }] : [
    { id: source.id, label: source.name + (isClipAsset(source.role) ? "（截帧）" : "") },
    ...(token ? [{ id: token, label: "角色定妆" }] : []),
  ];
  const estimate = spec ? videoEstimate(choice, spec) : imageEstimate(choice, 1, references.length, 1080, 1920);
  const details = {
    version: promptVersion, step, prompt: spec ? video : image, references,
    requestSeconds: spec ? requestedVideoSeconds(choice.provider, spec.seconds) : undefined,
    size: spec ? spec.resolution : choice.provider === "qwen" ? "1080 × 1920" : seedreamSize(choice.model, 1080, 1920),
    ratio: "9:16", audio: false,
  };
  const signature = digest([draft.id, draft.accountId, draft.skuId, shot.id, stage.signature,
    choice.provider, choice.model, choice.mode, details]);
  // File stamps guard the interval between confirmation and reservation only.
  // They must not invalidate old video tasks when a backup is restored.
  const paths = spec ? [studioPath(draft.id, "frame", token!)] :
    [assetPath(source), ...(token ? [studioPath(draft.id, "cast", token)] : [])];
  const files = paths.map(path => {
    const info = statSync(path, { throwIfNoEntry: false });
    return info && [info.size, info.mtimeMs, info.ctimeMs];
  });
  const wallet = spendAccount(draft);
  return {
    ...details, signature, spec, estimate, account: account.name, sku: dossier.sku,
    shotNumber: draft.shots.indexOf(shot) + 1, draftId: draft.id,
    unused: bindings.filter(item => !references.some(ref => ref.id === item.id)).map(item => item.name),
    budget: wallet && { committed: ledgerFen(wallet.committed) / 100, available: availableYuan(wallet, wallet.committed) },
    digest: digest([signature, draft.revision, estimate, costSources.usdCny, files]),
  };
}

export type GenerationPreview = ReturnType<typeof generationPreview> & {
  inspection?: { images: string[]; notes: string[]; product?: string; checklist: string[] };
};

export function verifyPreview(preview: GenerationPreview, expected: unknown) {
  if (preview.digest !== expected) throw new Error("素材、生成指令或报价有变化，请重新预览后确认");
}
