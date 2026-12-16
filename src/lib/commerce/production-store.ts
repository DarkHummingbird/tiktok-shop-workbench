import { readDirector } from "./director-plan";
import { auditStory, locationOf } from "./story-audit";
import { matchingReport } from "./vision-report";
import { cropFields } from "./clip-adjustments";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { commerceDir, previewBatch, store, type Snapshot } from "./store";
import { MAX_SHOTS, playbooks, type NewProduction, type Production, type Shot } from "./storyboard";
import { isClipAsset, type Format } from "./compiler";
import { outcomes } from "./continuity";
import { assertHandoff, settledTimeline } from "./timeline-store";
import { motions, palettes, voices, type CastLook, type StudioShot } from "./studio";
import { settledStudioCut } from "./studio-store";

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("草稿格式无效");
  return value as Record<string, unknown>;
}
function list(value: unknown, max: number) {
  if (!Array.isArray(value) || value.length > max) throw new Error("草稿列表无效");
  return value as unknown[];
}
function text(value: unknown, max: number, required = false) {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) throw new Error("请检查必填内容和字数");
  return value.trim();
}
function key(value: unknown) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw new Error("编号无效");
  return value;
}
function number(value: unknown, min: number, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new Error("分镜编号或秒数无效");
  return value;
}
function keys(value: unknown) {
  const items = list(value, 8).map(key);
  if (new Set(items).size !== items.length) throw new Error("素材重复");
  return items;
}

function named<T extends string>(value: unknown, choices: Record<T, unknown>): T {
  if (typeof value !== "string" || !Object.hasOwn(choices, value)) throw new Error("模拟制作配置无效");
  return value as T;
}
function decimal(value: unknown, min: number, max: number) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error("模拟制作参数超出范围");
  return value;
}

function continuityFields(raw: Record<string, unknown>) {
  const plannedEnd = text(raw.plannedEnd ?? "", 240);
  function observation(value: unknown) {
    const item = record(value);
    return { result: named(item.result, outcomes), state: text(item.state, 240, true),
      ...(item.person !== undefined && { person: text(item.person, 100) }),
      ...(item.object !== undefined && { object: text(item.object, 100) }),
      ...(item.scene !== undefined && { scene: text(item.scene, 100) }) };
  }
  const link = raw.handoff ? record(raw.handoff) : undefined;
  const entries = Object.entries(record(raw.observations ?? {}));
  if (entries.length > 200) throw new Error("单镜结尾记录过多");
  return {
    ...(plannedEnd && { plannedEnd }),
    ...(entries.length > 0 && { observations: Object.fromEntries(entries.map(([id, item]) => [key(id), observation(item)])) }),
    ...(link && { handoff: { ...observation(link), shotId: key(link.shotId), versionId: key(link.versionId),
      mode: named(link.mode, { cut: true, continue: true }),
      ...(link.mode === "continue" && link.useTail === true && { useTail: true }) } }),
  };
}

export function draftSnapshot(draft: NewProduction, timelineSeconds?: number) {
  const duration = timelineSeconds ?? (draft.shots.reduce((total, shot) => total + shot.seconds, 0) || 5);
  return previewBatch({ ...draft, duration, count: 1 })[0];
}

export function parseProduction(value: unknown): NewProduction {
  const raw = record(value);
  if (typeof raw.format !== "string" || !Object.hasOwn(playbooks, raw.format)) throw new Error("请选择创作玩法");
  const format = raw.format as Format;
  const rawInputs = record(raw.inputs);
  const inputs = Object.fromEntries(playbooks[format].fields.map(([id]) => [id, text(rawInputs[id], 300, true)]));
  const script = list(raw.script, 8).map(value => {
    const beat = record(value);
    return { action: text(beat.action, 600, true), lineA: text(beat.lineA, 1400), lineB: text(beat.lineB, 600) };
  });
  if (script.length !== playbooks[format].stages.length) throw new Error("脚本段落不完整");
  const draft: NewProduction = {
    id: key(raw.id), accountId: key(raw.accountId), skuId: key(raw.skuId), format,
    title: text(raw.title, 120, true), renderVersion: 2, inputs, refs: keys(raw.refs), script, shots: [],
  };
  if (raw.director !== undefined) draft.director = readDirector(raw.director);
  if (raw.creative !== undefined) {
    const item = record(raw.creative);
    const values = list(item.quotes, 3).map(value => text(value, 500));
    draft.creative = { ...(item.groupId !== undefined ? { groupId: key(item.groupId) } : {}), code: text(item.code, 100, true), angle: text(item.angle, 700), commentTopic: text(item.commentTopic, 100),
      quotes: values, skuFacts: text(item.skuFacts, 1400), sourcedClaim: text(item.sourcedClaim, 800),
      ...(item.referenceName !== undefined && { referenceName: text(item.referenceName, 180), cuts: list(item.cuts, 12).map(value => text(value, 100)) }) };
  }
  const snapshot = draftSnapshot(draft);
  const validAssets = new Map(snapshot.bindings.filter(asset => asset.role !== "pacing" && asset.role !== "voiceover").map(asset => [asset.id, asset]));
  draft.shots = list(raw.shots, MAX_SHOTS).map(value => {
    const shot = record(value);
    const assetId = key(shot.assetId);
    const refs = keys(shot.refs);
    if (!validAssets.has(assetId) || refs.some(id => !validAssets.has(id)) || !refs.includes(assetId)) throw new Error("镜头素材须来自当前草稿，且包含预览图");
    const framing = shot.framing;
    if (framing !== "fit" && framing !== "crop" && framing !== "blur") throw new Error("镜头构图无效");
    const seconds = number(shot.seconds, 1, 15);
    const asset = validAssets.get(assetId)!;
    const sourceStart = shot.sourceStart ?? 0;
    if (typeof sourceStart !== "number" || !Number.isFinite(sourceStart) || sourceStart < 0 ||
        (isClipAsset(asset.role) && sourceStart + seconds > (asset.duration ?? 0) + 0.001)) throw new Error("实拍片段的起点和时长超出了素材范围");
    const source = isClipAsset(asset.role) ? { sourceStart, keepAudio: shot.keepAudio === true && Boolean(asset.audio) } : {};
    const voiceId = shot.voiceId ? key(shot.voiceId) : undefined;
    if (voiceId && !snapshot.bindings.some(asset => asset.id === voiceId && asset.role === "voiceover")) {
      throw new Error("配音素材须来自当前草稿");
    }
    const override = shot.dialogue === undefined ? undefined : record(shot.dialogue);
    const dialogue = override && { lineA: text(override.lineA, 1400), lineB: text(override.lineB, 600) };
    return { id: key(shot.id), beat: number(shot.beat, 0, script.length - 1), seconds, framing, ...cropFields(framing, shot.crop),
      assetId, refs, direction: text(shot.direction, 600, true), ...continuityFields(shot), ...source, ...(voiceId && { voiceId }), ...(dialogue && { dialogue }) };
  });
  if (raw.studio !== undefined) {
    const studio = record(raw.studio);
    const cast = list(studio.cast, 2).map(value => {
      const look = record(value);
      const ref = text(look.ref, 128);
      if (ref && !snapshot.bindings.some(asset => asset.id === ref && asset.role === "presenter")) throw new Error("定妆参考须为本项目的人物图");
      return { name: text(look.name, 80, true), notes: text(look.notes, 500), ref,
        palette: named(look.palette, palettes) } satisfies CastLook;
    });
    if (!cast.length) throw new Error("请保留至少一位角色");
    const configured = record(studio.shots);
    const shotConfigs: Record<string, StudioShot> = {};
    for (const shot of draft.shots) {
      if (!Object.hasOwn(configured, shot.id)) continue;
      const options = record(configured[shot.id]);
      const frame = record(options.frame);
      const motion = record(options.motion);
      const voice = record(options.voice);
      const sync = record(options.sync);
      const ref = key(frame.ref);
      if (!validAssets.has(ref)) throw new Error("首帧参考须为本项目的图片或实拍素材");
      shotConfigs[shot.id] = {
        frame: { ref, notes: text(frame.notes, 600), cast: frame.cast === true,
          framing: named(frame.framing, { fit: true, blur: true, crop: true }) },
        motion: { ...(motion.auto === true && { auto:true }), move: named(motion.move, motions), notes: text(motion.notes, 600) },
        voice: { lineA: text(voice.lineA, 1400), lineB: text(voice.lineB, 600), speed: decimal(voice.speed, 0.6, 1.6),
          tone: named(voice.tone, voices) },
        sync: { offset: decimal(sync.offset, -0.5, 0.5), strength: named(sync.strength, { subtle: true, clear: true }),
          anchor: named(sync.anchor, { left: true, right: true }) },
      };
    }
    draft.studio = { cast, shots: shotConfigs };
  }
  if (new Set(draft.shots.map(shot => shot.id)).size !== draft.shots.length) throw new Error("分镜编号重复");
  return draft;
}

export function readProduction(id: string) {
  const row = store().prepare("SELECT revision,draft FROM productions WHERE id=?").get(id) as { revision: number; draft: string } | undefined;
  if (!row) throw new Error("草稿不存在");
  return { ...JSON.parse(row.draft), revision: row.revision } as Production;
}

export function listProductions() {
  const rows = store().prepare("SELECT id,revision,draft FROM productions ORDER BY rowid DESC").all() as { id: string; revision: number; draft: string }[];
  return rows.map(row => ({ ...JSON.parse(row.draft), revision: row.revision } as Production));
}

export function pendingScriptReview(projectId: string, revision: number) {
  return Boolean(store().prepare(`SELECT 1 FROM script_reviews WHERE projectId=? AND revision=?
    AND json_extract(payload, '$.decidedAt') IS NULL`).get(projectId, revision));
}

export function saveProduction(raw: unknown, expectedRevision: unknown) {
  const draft = parseProduction(raw);
  const revision = number(expectedRevision, 0, Number.MAX_SAFE_INTEGER - 1);
  const db = store();
  const result = revision === 0
    ? db.prepare("INSERT OR IGNORE INTO productions VALUES (?,1,?)").run(draft.id, JSON.stringify(draft))
    : db.prepare(`UPDATE productions SET revision=revision+1,draft=? WHERE id=? AND revision=?
        AND (? = 0 OR json_array_length(productions.draft, '$.shots') > 0 OR NOT EXISTS (
          SELECT 1 FROM script_reviews WHERE projectId=productions.id AND script_reviews.revision=productions.revision
          AND json_extract(payload, '$.decidedAt') IS NULL
        ))`).run(JSON.stringify(draft), draft.id, revision, draft.shots.length);
  if (!result.changes) {
    const awaitingReview = revision > 0 && draft.shots.length && db.prepare(`
      SELECT 1 FROM script_reviews JOIN productions ON projectId=productions.id AND script_reviews.revision=productions.revision
      WHERE productions.id=? AND productions.revision=? AND json_array_length(productions.draft, '$.shots')=0
      AND json_extract(payload, '$.decidedAt') IS NULL`).get(draft.id, revision);
    if (awaitingReview) throw new Error("请先确认脚本评审，再生成分镜");
    throw new Error("此草稿已在其他窗口更新，请重新打开后再编辑");
  }
  return { ...draft, revision: revision + 1 };
}


export function createVariants(id: string, revision: number, variantIds: string[]) {
  const db = store();
  return db.transaction(() => {
    const draft = readProduction(id);
    if (draft.revision !== revision) throw new Error("草稿有更新，请重新打开");
    const angles = ["问题开场", "实物特写", "场景演示"];
    const english = /^en|英语/i.test(draftSnapshot(draft).account.language);
    const hooks = english ? ["Ever run into this problem?", "Take a closer look.", "Here's how it works in use."] :
      ["你也会遇到这个问题吗？", "先看一个商品细节。", "看一下它在实际场景里怎么用。"];
    return variantIds.map((variantId, index) => {
      const existing = db.prepare("SELECT 1 FROM production_variants WHERE baseId=? AND variantId=?").get(id, variantId);
      if (existing) return readProduction(variantId);
      const angle = angles[index];
      const script = draft.script.map((beat, i) => i === 0
        ? { ...beat, action: `${angle}。 ${beat.action}`.slice(0, 600), lineA: hooks[index] }
        : beat);
      const shots = draft.shots.map(shot => ({ ...shot, observations: undefined, handoff: undefined, id: crypto.randomUUID(), ...(shot.beat === 0 && (!shot.dialogue || shot.dialogue.lineA) && {
        direction: `${angle}。 ${shot.direction}`.slice(0, 600),
        dialogue: shot.dialogue ? { ...shot.dialogue, lineA: hooks[index] } : undefined,
      }) }));
      const variant = saveProduction({ ...draft, id: variantId, title: `${draft.title.slice(0, 110)} · ${angle}`, script, shots,
        studio: draft.studio ? { cast: draft.studio.cast, shots: {} } : undefined }, 0);
      db.prepare("INSERT INTO production_variants VALUES (?,?)").run(id, variantId);
      return variant;
    });
  }).immediate();
}

export function shotPath(draft: Production, shot: Shot) {
  const visual = { ...shot, observations: undefined };
  const hash = createHash("sha256").update(JSON.stringify(draft.renderVersion === 2 ? [2, visual, draft.script[shot.beat]] : [visual, draft.script[shot.beat]])).digest("hex");
  return join(commerceDir(), "shots", draft.id, `${hash}.mp4`);
}

export function productionPreviews(draft: Production) {
  return draft.shots.filter(shot => existsSync(shotPath(draft, shot))).map(shot => shot.id);
}

export function queueProduction(id: string, revision: number, mode: boolean | "timeline" = false, expectedVersions?: unknown) {
  const db = store();
  return db.transaction(() => {
    const draft = readProduction(id);
    if (draft.revision !== revision) throw new Error("草稿有更新，请重新打开");
    if (!draft.shots.length || (!mode && productionPreviews(draft).length !== draft.shots.length)) throw new Error("请先模拟预览全部镜头");
    for (const shot of draft.shots) assertHandoff(draft, shot);
    const studioCut = mode === true ? settledStudioCut(draft) : undefined;
    const timelineCut = mode === "timeline" ? settledTimeline(draft) : undefined;
    if (new Set(draft.shots.map(shot => shot.beat)).size !== draft.script.length) throw new Error("每段脚本至少需要一个镜头");
    // A selection can change in another tab without advancing the draft revision.
    if (timelineCut && expectedVersions !== undefined &&
      (!Array.isArray(expectedVersions) || expectedVersions.length !== timelineCut.clips.length ||
        timelineCut.clips.some((clip, index) => clip.id !== expectedVersions[index]))) {
      throw new Error("选用的镜头版本已变化，请重新打开项目核对后再送审");
    }
    const selection = timelineCut?.clips.map(clip => clip.id) ?? studioCut?.clips;
    const batchId = `production-${id}-${revision}${selection ? "-" + createHash("sha256").update(JSON.stringify(selection)).digest("hex") : ""}`;
    const previous = db.prepare("SELECT id FROM jobs WHERE batchId=?").get(batchId) as { id: string } | undefined;
    if (previous) return previous.id;
    if (pendingScriptReview(id, revision)) throw new Error("请先回到脚本，确认采用建议或保留原稿后再送审");
    const snapshot: Snapshot = { ...draftSnapshot(draft, timelineCut?.clips.reduce((sum, clip) => sum + clip.seconds, 0)), production: draft, ...(studioCut && { studioCut }), ...(timelineCut && { timelineCut }) };
    const problem = auditStory(draft,snapshot.dossier).find(row => row.blocking);
    if (problem) throw new Error("请在剧情核对中处理后再送审 · " + locationOf(problem));
    if (timelineCut) snapshot.visionReport = matchingReport(draft, timelineCut.clips, snapshot.dossier);
    const jobId = crypto.randomUUID();
    db.prepare(`INSERT INTO jobs (id,batchId,accountId,status,mode,quoted,actual,snapshot,created,updated)
      VALUES (?,?,?,'queued','mock',0,0,?,?,?)`).run(jobId, batchId, draft.accountId, JSON.stringify(snapshot), new Date().toISOString(), Date.now());
    return jobId;
  }).immediate();
}
