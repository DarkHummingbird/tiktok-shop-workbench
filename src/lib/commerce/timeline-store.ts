import { directorStart } from "./director-plan";
import { continuityWarning } from "./continuity";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { commerceDir, store } from "./store";
import { shotLines, type Production, type Shot } from "./storyboard";
import { studioShot } from "./studio";
import { timelineCaptionTrack, type TimelineCut, type TimelineState, type TimelineVersion } from "./timeline";

export function timelineClipPath(draftId: string, versionId: string) {
  return join(commerceDir(), "timeline", draftId, `${versionId}.mp4`);
}

type Selection = { versionId: string; history: string[] };
function readSelection(draftId: string, shotId: string): Selection | undefined {
  const row = store().prepare("SELECT versionId,history FROM timeline_selections WHERE draftId=? AND shotId=?")
    .get(draftId, shotId) as { versionId: string; history: string } | undefined;
  return row && { versionId: row.versionId, history: JSON.parse(row.history) };
}

export function assertHandoff(draft: Production, shot: Shot) {
  if (!shot.handoff) return;
  const index = draft.shots.findIndex(item => item.id === shot.id);
  const previous = draft.shots[index - 1];
  const warning = continuityWarning(previous, shot, previous && readSelection(draft.id, previous.id)?.versionId);
  if (warning) throw new Error(`第 ${index + 1} 镜：${warning}`);
}

export function timelineInputSignature(draft: Production, shot: Shot, source: TimelineVersion["source"]) {
  const spec = source === "studio" && draft.studio && studioShot(draft, shot);
  const studio = spec && draft.studio ? [draft.studio.cast,
    { ...spec, motion:{ move:spec.motion.move, notes:spec.motion.notes } }] : null;
  // Ignore draft revision and ordering. Only the effective inputs for this shot can stale its clip.
  const inputs = [shot.direction, shot.assetId, shot.refs, shot.seconds, shot.framing,
    shot.sourceStart ?? 0, Boolean(shot.keepAudio), shot.voiceId ?? null,
    draft.script[shot.beat]?.action, shotLines(shot, draft.script), studio, ...(shot.crop ? [shot.crop] : []),
    ...(shot.handoff ? [shot.handoff] : []), ...(source==="studio" ? directorStart(draft,shot) : []), ...(shot.plannedEnd ? [shot.plannedEnd] : [])];
  return createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
}

function needsReview(draft: Production, shot: Shot, version: TimelineVersion) {
  const signature = timelineInputSignature(draft, shot, version.source);
  if (version.inputSignature === signature) return false;
  return !store().prepare("SELECT 1 FROM timeline_review_confirmations WHERE draftId=? AND versionId=? AND signature=?")
    .get(draft.id, version.id, signature);
}

export function confirmTimelineVersion(draft: Production, shotId: string, versionId: string) {
  const db = store();
  db.transaction(() => {
    const latest = db.prepare("SELECT revision FROM productions WHERE id=?").get(draft.id) as { revision: number } | undefined;
    if (latest?.revision !== draft.revision) throw new Error("草稿有更新，请重新打开");
    const shot = draft.shots.find(item => item.id === shotId);
    const picked = readSelection(draft.id, shotId);
    const version = readTimelineVersion(draft.id, versionId);
    if (!shot || picked?.versionId !== versionId || version?.shotId !== shotId || !existsSync(timelineClipPath(draft.id, version.id))) {
      throw new Error("请先选用并查看要沿用的版本");
    }
    db.prepare(`INSERT INTO timeline_review_confirmations VALUES (?,?,?)
      ON CONFLICT(draftId,versionId) DO UPDATE SET signature=excluded.signature`)
      .run(draft.id, version.id, timelineInputSignature(draft, shot, version.source));
  }).immediate();
}

export function timelineState(draft: Production): TimelineState {
  const db = store();
  const rows = db.prepare("SELECT shotId,payload FROM timeline_versions WHERE draftId=? ORDER BY rowid DESC")
    .all(draft.id) as { shotId: string; payload: string }[];
  return Object.fromEntries(draft.shots.map(shot => {
    const versions = rows.filter(row => row.shotId === shot.id).map(row => JSON.parse(row.payload) as TimelineVersion);
    const pick = readSelection(draft.id, shot.id);
    const outdated = versions.filter(version => needsReview(draft, shot, version)).map(version => version.id);
    return [shot.id, { versions, selected: pick?.versionId ?? null, canRollback: Boolean(pick?.history.length),
      outdated, needsReview: Boolean(pick && outdated.includes(pick.versionId)) }];
  }));
}

export function readTimelineVersion(draftId: string, id: string) {
  const row = store().prepare("SELECT payload FROM timeline_versions WHERE id=? AND draftId=?")
    .get(id, draftId) as { payload: string } | undefined;
  return row && (JSON.parse(row.payload) as TimelineVersion);
}

export function selectTimelineVersion(draft: Production, shotId: string, versionId?: string) {
  if (!draft.shots.some(shot => shot.id === shotId)) throw new Error("镜头不存在");
  const db = store();
  db.transaction(() => {
    const latest = db.prepare("SELECT revision FROM productions WHERE id=?").get(draft.id) as { revision: number } | undefined;
    if (latest?.revision !== draft.revision) throw new Error("草稿有更新，请重新打开");
    const previous = readSelection(draft.id, shotId);
    if (versionId && versionId === previous?.versionId) return;
    const history = previous?.history ?? [];
    const next = versionId ?? history.pop();
    if (!next) throw new Error("此镜头没有可回退的选用版本");
    const version = readTimelineVersion(draft.id, next);
    if (!version || version.shotId !== shotId || !existsSync(timelineClipPath(draft.id, next))) {
      throw new Error("该版本不属于此镜头，或预览文件缺失");
    }
    if (versionId && previous) history.push(previous.versionId);
    db.prepare(`INSERT INTO timeline_selections VALUES (?,?,?,?)
      ON CONFLICT(draftId,shotId) DO UPDATE SET versionId=excluded.versionId,history=excluded.history`)
      .run(draft.id, shotId, next, JSON.stringify(history));
  }).immediate();
}

export function settledTimeline(draft: Production): TimelineCut {
  const clips = draft.shots.map((shot, index) => {
    const pick = readSelection(draft.id, shot.id);
    const version = pick && readTimelineVersion(draft.id, pick.versionId);
    if (!version || version.shotId !== shot.id || !existsSync(timelineClipPath(draft.id, version.id))) {
      throw new Error(`镜头 ${index + 1} 还没有可用的时间线版本`);
    }
    if (needsReview(draft, shot, version)) throw new Error(`镜头 ${index + 1} 的已选版本需要核对，请重新制作或确认沿用后再送审`);
    return version;
  });
  const retainedVersionIds = clips.filter((version, index) =>
    timelineInputSignature(draft, draft.shots[index], version.source) !== version.inputSignature).map(version => version.id);
  return { clips, captions: timelineCaptionTrack(clips), ...(retainedVersionIds.length && { retainedVersionIds }) };
}
