// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { decideScriptReview, runScriptReview, scriptReviewHistory } from "./script-review-store";
import { pendingScriptReview, queueProduction, readProduction, saveProduction, shotPath } from "./production-store";
import { seedStoryboard } from "./storyboard";
import { store, workspace } from "./store";

const dir = mkdtempSync(join(tmpdir(), "shop-script-review-"));

beforeAll(() => {
  vi.stubEnv("APP_DATA_DIR", dir);
  const db = store();
  db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("shop", "测试账号", "general", "US", "中文", "自然", 0);
  db.prepare("INSERT INTO dossiers VALUES (?,?,?,?,?,?,?,?,?)").run("sku", "BOX", "收纳盒", "general", "", "12 cm", "", "", "");
  db.prepare("INSERT INTO assets VALUES (?,?,?,?,?,?)").run("product", "原图", "product", "sku", "png", "image/png");
});
afterAll(() => {
  store().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

function createDraft() {
  return saveProduction({ id: crypto.randomUUID(), accountId: "shop", skuId: "sku", title: "脚本评审样例",
    format: "skit", inputs: { actorA: "甲", actorB: "乙", setup: "桌面太乱", punchline: "原来东西都在抽屉" },
    refs: ["product"], shots: [], script: [
      { action: "展示产品效果", lineA: "大家好，这个12 cm的收纳盒可以放在桌角，看看我怎么把便签放进去。", lineB: "因此，我把另一张便签也放进这里。" },
      { action: "甲把便签盒移到桌角", lineA: "放这儿更顺手。", lineB: "" },
      { action: "乙拉开抽屉", lineA: "赶紧下单。", lineB: "" },
    ] }, 0);
}

it("runs the upstream panel shape without changing draft text, then applies only checked lines", () => {
  const draft = createDraft();
  const review = runScriptReview(draft.id, draft.revision);
  expect(review.report.verdicts.map(item => item.judge)).toEqual(["pace", "voice", "idea", "structure", "visual"]);
  expect(review.report.verdicts.every(item => item.issues.length > 0)).toBe(true);
  expect(review.changes.map(item => item.field)).toEqual(["lineA", "lineB"]);
  expect(review.changes[0].after).toContain("12 cm");
  expect(runScriptReview(draft.id, draft.revision).id).toBe(review.id);
  expect(readProduction(draft.id).script).toEqual(draft.script);
  expect(() => saveProduction({ ...draft, shots: seedStoryboard(draft, workspace().assets) }, draft.revision)).toThrow("请先确认脚本评审");
  expect(() => decideScriptReview(draft.id, review.id, draft.revision, ["unknown"])).toThrow("请选择本次评审");
  const result = decideScriptReview(draft.id, review.id, draft.revision, [review.changes[0].id]);
  expect(result.draft.script[0]).toEqual({ ...draft.script[0], lineA: review.changes[0].after });
  expect(result.review.decidedAt).toBeTruthy();
  expect(scriptReviewHistory(draft.id)[0].selected).toEqual([review.changes[0].id]);
  expect(decideScriptReview(draft.id, review.id, draft.revision, result.review.selected)).toEqual(result);
  expect(saveProduction({ ...result.draft, shots: seedStoryboard(result.draft, workspace().assets) }, result.draft.revision).shots).toHaveLength(3);
});

it("keeps a stale review readable and requires confirmation only for the current reviewed version", () => {
  const draft = createDraft();
  const old = runScriptReview(draft.id, draft.revision);
  const edited = saveProduction({ ...draft, title: "运营改稿" }, draft.revision);
  expect(() => decideScriptReview(draft.id, old.id, draft.revision, [])).toThrow("脚本已更新");
  const current = runScriptReview(draft.id, edited.revision);
  const kept = decideScriptReview(draft.id, current.id, edited.revision, []);
  expect(kept.draft.revision).toBe(edited.revision);
  expect(kept.draft.script).toEqual(edited.script);
  expect(scriptReviewHistory(draft.id).map(item => item.id)).toEqual([current.id, old.id]);
});

it("prevents a new submission from an existing storyboard while its current script review is pending", () => {
  const original = createDraft();
  const draft = saveProduction({ ...original, shots: seedStoryboard(original, workspace().assets) }, original.revision);
  for (const shot of draft.shots) {
    const path = shotPath(draft, shot);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "mock");
  }
  const report = runScriptReview(draft.id, draft.revision);
  expect(pendingScriptReview(draft.id, draft.revision)).toBe(true);
  expect(() => queueProduction(draft.id, draft.revision)).toThrow("请先回到脚本");
  decideScriptReview(draft.id, report.id, draft.revision, []);
  expect(pendingScriptReview(draft.id, draft.revision)).toBe(false);
  expect(queueProduction(draft.id, draft.revision)).toBeTruthy();
});
