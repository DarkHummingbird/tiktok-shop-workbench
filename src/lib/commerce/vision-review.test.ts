// @vitest-environment node
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { backupStream, restoreBackup } from "./backup";
import type { Asset, Dossier } from "./compiler";
import { queueProduction, saveProduction } from "./production-store";
import { renderNormalizedClip } from "./production-render";
import { seedScript, seedStoryboard } from "./storyboard";
import { assetPath, readJob, restoreRoot, store } from "./store";
import { selectTimelineVersion, timelineClipPath, timelineInputSignature, timelineState } from "./timeline-store";
import { adoptRepair, repairVisionShot } from "./vision-repair";
import { visionHistory } from "./vision-report";
import { runVisionReview } from "./vision-review";

const root = mkdtempSync(join(tmpdir(), "vision-fixture-"));
const item: Asset = { id: "paper", name: "纸盒正面", role: "product", skuId: "paper-box", extension: "png", mime: "image/png" };
const sku: Dossier = { id: "paper-box", name: "方形纸盒", sku: "AB", category: "general", facts: "白色", guardrails: "不露背面",
  audience: "", claims: "", evidence: "" };
const inputs = { actorA: "小张", actorB: "小李", setup: "找纸", punchline: "找到了" };
const script = seedScript("skit", inputs, sku);
const example = join(process.cwd(), "public/examples/tissue.png");
const source = join(root, "source.mp4");

beforeAll(async () => {
  vi.stubEnv("APP_DATA_DIR", root);
  store().prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("account", "演示", "general", "US", "English", "direct", 0);
  store().prepare("INSERT INTO dossiers VALUES (@id,@sku,@name,@category,@audience,@facts,@claims,@evidence,@guardrails)").run(sku);
  store().prepare("INSERT INTO assets VALUES (@id,@name,@role,@skuId,@extension,@mime)").run(item);
  mkdirSync(dirname(assetPath(item)), { recursive: true });
  copyFileSync(example, assetPath(item));
  await renderNormalizedClip({ source: example, output: source, seconds: 1, offset: 0, video: false, framing: "fit", audio: true, keepAudio: false });
});

afterAll(() => {
  store().close();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function setup(id: string) {
  const base = { id, title: id, accountId: "account", skuId: sku.id, refs: [item.id], format: "skit" as const, inputs, script };
  const draft = saveProduction({ ...base, shots: seedStoryboard(base, [item], 3) }, 0);
  const versions = draft.shots.map((shot, index) => {
    const version = id + "-" + index;
    const path = timelineClipPath(id, version);
    mkdirSync(dirname(path), { recursive: true });
    copyFileSync(source, path);
    store().prepare("INSERT INTO timeline_versions VALUES (?,?,?,?)").run(version,id,shot.id,JSON.stringify({
      id: version, shotId: shot.id, title: "实拍版", assetId: item.id, source: "footage", seconds: 1, keepAudio: true,
      captions: [{ startSec: 0, endSec: 1, text: "字幕" + index }], inputSignature: timelineInputSignature(draft, shot, "footage"),
    }));
    selectTimelineVersion(draft, shot.id, version);
    return version;
  });
  return { draft, versions };
}

it("checks real frames, keeps the current cut, and freezes only the selected repair after reinspection", async () => {
  const { draft, versions } = setup("review");
  const report = await runVisionReview(draft.id, 1, versions);
  expect(report.rows.map(row => row.checks.find(check => check.status === "issue")?.axis)).toEqual(["product","action","story"]);
  expect(report.rows[2].measurements).toMatchObject({ productId: "paper", transition: 0, movement: 0 });
  const oldJob = queueProduction(draft.id, 1, "timeline", versions);
  const shot = draft.shots[2];
  const target = { project: draft.id, revision: 1, shotId: shot.id, versions, reportId: report.id };
  const candidate = await repairVisionShot(target, "延续纸盒位置", "bridge");
  expect(candidate.visionRepair?.prompt).toContain("延续纸盒位置");
  expect(candidate.captions[0].text).toBe("字幕2");
  expect(candidate.purpose).toBe("simulation");
  expect((await repairVisionShot(target, "延续纸盒位置", "bridge")).id).toBe(candidate.id);
  expect(timelineState(draft)[shot.id].selected).toBe(versions[2]);
  expect(() => adoptRepair(target, versions[1])).toThrow("对应的返工版本");
  adoptRepair(target, candidate.id);
  await expect(runVisionReview(draft.id, 1, versions)).rejects.toThrow("选版已变化");
  const changed = [versions[0], versions[1], candidate.id];
  const next = await runVisionReview(draft.id, 1, changed);
  expect(next.rows[2].checks[2].status).toBe("recheck");
  const newJob = queueProduction(draft.id, 1, "timeline", changed);
  expect(readJob(newJob).snapshot.visionReport?.id).toBe(next.id);
  expect(readJob(oldJob).snapshot.visionReport?.id).toBe(report.id);
  expect(readJob(oldJob).snapshot.timelineCut?.clips[2].id).toBe(versions[2]);
  selectTimelineVersion(draft, shot.id);
  expect(timelineState(draft)[shot.id].selected).toBe(versions[2]);
  expect(visionHistory(draft.id)).toHaveLength(2);
  expect(store().prepare("SELECT count(*) AS n FROM shop_spend").get()).toEqual({ n: 0 });
  const backup = await restoreBackup(await backupStream());
  expect(readFileSync(join(restoreRoot(), backup, "timeline", draft.id, candidate.id + ".mp4"))
    .equals(readFileSync(timelineClipPath(draft.id, candidate.id)))).toBe(true);
}, 20000);

it("scopes simulated defects by shot and rejects outdated or unrelated repair requests", async () => {
  const { draft, versions } = setup("target");
  const shotId = draft.shots[1].id;
  await expect(runVisionReview(draft.id, 1, versions, "other")).rejects.toThrow("不属于");
  const result = await runVisionReview(draft.id, 1, versions, shotId);
  expect(result.rows[1].checks.every(check => check.status === "issue")).toBe(true);
  expect(result.rows[0].checks[0].status).toBe("clear");
  const target = { project: draft.id, revision: 1, versions, shotId, reportId: result.id };
  await expect(repairVisionShot({ ...target, shotId: draft.shots[0].id }, "无关镜头", "detail")).rejects.toThrow("没有可用");
  const candidate = await repairVisionShot(target, "保持手势", "move");
  store().prepare("UPDATE dossiers SET facts='调整资料' WHERE id=?").run(sku.id);
  try {
    expect(() => adoptRepair(target, candidate.id)).toThrow("质检记录已变化");
    expect(readJob(queueProduction(draft.id, 1, "timeline", versions)).snapshot.visionReport).toBeUndefined();
  } finally { store().prepare("UPDATE dossiers SET facts=? WHERE id=?").run(sku.facts, sku.id); }
  await expect(runVisionReview(draft.id, 2, versions)).rejects.toThrow("草稿已变化");
});

it("marks missing frames and broken product references as unavailable instead of inventing verdicts", async () => {
  const { draft, versions } = setup("missing");
  writeFileSync(timelineClipPath(draft.id, versions[0]), "broken");
  writeFileSync(assetPath(item), "broken");
  try {
    const report = await runVisionReview(draft.id, 1, versions);
    expect(report.rows[0].readable).toBe(false);
    expect(report.rows[1].checks.map(item => item.status)).toEqual(["unknown","issue","unknown"]);
  } finally { copyFileSync(example, assetPath(item)); }
});

it("refuses live mode for every new action before inspecting or creating a version", async () => {
  const { POST } = await import("@/app/api/shop/route");
  for (const action of ["vision-inspect","vision-repair","vision-adopt"]) {
    const response = await POST(new Request("http://localhost/api/shop", { method: "POST",
      headers: { "Content-Type": "application/json", host: "localhost", origin: "http://localhost" },
      body: JSON.stringify({ action, mode: "live", confirmed: true }) }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("仅支持本地模拟");
  }
});
