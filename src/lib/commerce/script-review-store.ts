import { generateShopAIText } from "./ai-connections";
import type { ShopAIProvider } from "./ai-catalog";
import { readProduction, saveProduction } from "./production-store";
import { parseShopScriptReview, scriptJudgePrompt, simulateScriptJudges, type ShopScriptReview } from "./script-review";
import type { Production } from "./storyboard";
import { store } from "./store";

function decode(row: unknown) {
  return JSON.parse((row as { payload: string }).payload) as ShopScriptReview;
}

export function scriptReviewHistory(projectId: string) {
  return store().prepare("SELECT payload FROM script_reviews WHERE projectId=? ORDER BY revision DESC LIMIT 50")
    .all(projectId).map(decode);
}

export function runScriptReview(projectId: string, revision: number) {
  const db = store();
  return db.transaction(() => {
    const draft = readProduction(projectId);
    if (draft.revision !== revision) throw new Error("脚本已更新，请重新打开后再评审");
    const existing = db.prepare("SELECT payload FROM script_reviews WHERE projectId=? AND revision=?").get(projectId, revision);
    if (existing) return decode(existing);
    const { report, changes, prompt } = simulateScriptJudges(draft);
    const review: ShopScriptReview = {
      id: crypto.randomUUID(), projectId, revision, mode: "mock", created: Date.now(),
      report, changes, prompt, decidedAt: null, selected: [], resultRevision: null,
    };
    db.prepare("INSERT INTO script_reviews VALUES (?,?,?,?)").run(review.id, projectId, revision, JSON.stringify(review));
    return review;
  }).immediate();
}

const activeReviews = new Map<string, Promise<ShopScriptReview>>();

export async function runAPIScriptReview(projectId: string, revision: number, provider: ShopAIProvider) {
  const draft = readProduction(projectId);
  if (draft.revision !== revision) throw new Error("脚本已更新，请重新打开后再评审");
  const db = store();
  const find = () => db.prepare("SELECT payload FROM script_reviews WHERE projectId=? AND revision=?").get(projectId, revision);
  const existing = find();
  if (existing) return decode(existing);
  const key = projectId + ":" + revision;
  const inFlight = activeReviews.get(key);
  if (inFlight) return inFlight;
  const run = async () => {
    const prompt = scriptJudgePrompt(draft);
    const result = await generateShopAIText(provider, prompt);
    const parsed = parseShopScriptReview(draft, result.text);
    return db.transaction(() => {
      if (readProduction(projectId).revision !== revision) throw new Error("模型评审期间脚本已更新。请按现稿重新评审");
      const saved = find();
      if (saved) return decode(saved);
      const review: ShopScriptReview = {
        id: crypto.randomUUID(), projectId, revision, created: Date.now(), mode: "api", provider, model: result.model,
        report: parsed.report, changes: parsed.changes, prompt, decidedAt: null, selected: [], resultRevision: null,
      };
      db.prepare("INSERT INTO script_reviews VALUES (?,?,?,?)").run(review.id, projectId, revision, JSON.stringify(review));
      return review;
    }).immediate();
  };
  const task = run().finally(() => activeReviews.delete(key));
  activeReviews.set(key, task);
  return task;
}

export function decideScriptReview(projectId: string, reviewId: string, revision: number, selected: string[]) {
  const db = store();
  return db.transaction(() => {
    const row = db.prepare("SELECT payload FROM script_reviews WHERE id=? AND projectId=?").get(reviewId, projectId);
    if (!row) throw new Error("找不到该项目的脚本评审记录");
    const review = decode(row);
    const draft = readProduction(projectId);
    const identical = review.selected.length === selected.length && selected.every(id => review.selected.includes(id));
    if (review.decidedAt !== null && identical && review.revision === revision && draft.revision === review.resultRevision) {
      return { review, draft };
    }
    if (review.decidedAt !== null || review.revision !== revision || draft.revision !== revision) {
      throw new Error("这份评审已处理或脚本已更新，请按当前稿重新评审");
    }
    if (new Set(selected).size !== selected.length || selected.some(id => !review.changes.some(item => item.id === id))) {
      throw new Error("请选择本次评审中的修改建议");
    }
    const applied = review.changes.filter(item => selected.includes(item.id));
    let current = draft;
    if (applied.length) {
      const script = draft.script.map(beat => ({ ...beat }));
      for (const item of applied) script[item.beat][item.field] = item.after;

      // Per-shot dialogue overrides and authored studio voice take precedence.
      const next: Production = { ...draft, script };
      if (draft.studio) {
        const studioShots = { ...draft.studio.shots };
        for (const shot of draft.shots) {
          if (shot.dialogue || !studioShots[shot.id]) continue;
          const config = studioShots[shot.id];
          const voice = { ...config.voice };
          for (const key of ["lineA", "lineB"] as const) {
            if (voice[key] === draft.script[shot.beat][key]) voice[key] = script[shot.beat][key];
          }
          studioShots[shot.id] = { ...config, voice };
        }
        next.studio = { ...draft.studio, shots: studioShots };
      }
      current = saveProduction(next, revision);
    }
    const updated = { ...review, decidedAt: Date.now(), selected, resultRevision: current.revision };
    db.prepare("UPDATE script_reviews SET payload=? WHERE id=?").run(JSON.stringify(updated), reviewId);
    return { review: updated, draft: current };
  }).immediate();
}
