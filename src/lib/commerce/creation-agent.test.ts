// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { runCreationAgent, reviseAgentShot } from "./creation-agent";
import type { Format } from "./compiler";
import { readProduction, saveProduction } from "./production-store";
import { seedStoryboard } from "./storyboard";
import { store, workspace } from "./store";

const dir = mkdtempSync(join(tmpdir(), "creation-agent-"));

beforeAll(() => {
  vi.stubEnv("APP_DATA_DIR", dir);
  const db = store();
  db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("general", "测试账号", "general", "US", "English", "Direct and practical", 0);
  db.prepare("INSERT INTO dossiers VALUES (?,?,?,?,?,?,?,?,?)").run("sku", "BOX", "收纳盒", "general", "", "PP", "收纳小物", "产品包装", "");
  db.prepare("INSERT INTO assets VALUES (?,?,?,?,?,?)").run("product", "原图", "product", "sku", "png", "image/png");
});
afterAll(() => {
  store().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

it.each<[Format, string, string]>([
  ["ugc", "做个开箱体验", "出镜人设"],
  ["remake", "参考广告改编", "参考片开场时间与手法"],
  ["drama", "做一条剧情带货", "主角与目标"],
  ["skit", "拍两人反转", "角色 A"],
])("routes %s, asks for missing inputs and waits for confirmation", (format, text, first) => {
  const id = crypto.randomUUID();
  let result = runCreationAgent(id, 0, { type: "start", accountId: "general", skuId: "sku", brief: text });
  expect(result.session.format).toBe(format);
  if (format === "remake") {
    expect(result.step).toBe("assets");
    store().prepare("INSERT INTO assets VALUES (?,?,?,?,?,?)").run("pacing", "参考", "pacing", "sku", "mp4", "video/mp4");
    result = runCreationAgent(id, 0, { type: "resume" });
  }
  expect(result.label).toBe(first);
  expect(() => runCreationAgent(id, 1, { type: "confirm", concept: 0 })).toThrow("先完成");
  for (const answer of ["店员", "桌面太乱", "办公室整理", "收纳小物"]) {
    expect(result.step).toBe("answer");
    result = runCreationAgent(id, result.session.revision, { type: "answer", text: answer });
  }
  expect(result.step).toBe("confirm");
  expect(() => readProduction(id)).toThrow();
  const choice = result.concepts![1];
  const complete = runCreationAgent(id, result.session.revision, { type: "confirm", concept: choice.id });
  expect(complete.session.projectId).toBe(id);
  expect(runCreationAgent(id, result.session.revision, { type: "confirm", concept: choice.id }).session.projectId).toBe(id);
  const draft = readProduction(id);
  expect(draft.script[0].action).toContain(choice.direction);
  expect(draft.format).toBe(format);
  if (format === "remake") expect(draft.refs).toContain("pacing");

  const withShots = saveProduction({ ...draft, shots: seedStoryboard(draft, workspace().assets) }, draft.revision);
  const [one, two] = withShots.shots;
  expect(() => reviseAgentShot(id, withShots.revision, two.id, "时长改成 40 秒", false)).toThrow();
  const preview = reviseAgentShot(id, withShots.revision, two.id, "把画面改成手部特写", false);
  expect(preview.shot?.direction).toBe("手部特写");
  expect(readProduction(id).shots[1]).toEqual(two);
  const saved = reviseAgentShot(id, withShots.revision, two.id, "把画面改成手部特写", true).draft!;
  expect(saved.shots[0]).toEqual(one);
  expect(saved.shots[1]).toEqual({ ...two, direction: "手部特写" });
  expect(() => reviseAgentShot(id, withShots.revision, two.id, "把台词改成试试看", true)).toThrow("草稿已更新");
});

it("asks the operator to resolve ambiguous routing and rejects stale replies", () => {
  const id = crypto.randomUUID();
  const result = runCreationAgent(id, 0, { type: "start", accountId: "general", skuId: "sku", brief: "想让观众认识商品" });
  expect(result.step).toBe("route");
  expect(runCreationAgent(id, 1, { type: "route", format: "ugc" }).step).toBe("answer");
  expect(() => runCreationAgent(id, 1, { type: "answer", text: "店员" })).toThrow("另一个窗口");
});

it("keeps the shot unchanged until a multi-turn proposal is confirmed and records the execution", async () => {
  const { converseAboutShot } = await import("./shot-conversation");
  const { skillHistory } = await import("./skill-history");
  const id = crypto.randomUUID();
  let result = runCreationAgent(id, 0, { type: "start", accountId: "general", skuId: "sku",
    brief: "开箱体验；出镜人设：店员；受众痛点：小物散乱；要拍的使用动作：收纳；购买引导：查看商品" });
  result = runCreationAgent(id, result.session.revision, { type: "confirm", concept: 0 });
  const draft = readProduction(result.session.projectId!);
  const stage = saveProduction({ ...draft, shots: seedStoryboard(draft, workspace().assets) }, draft.revision);
  const [one, two] = stage.shots;
  const run = (command: "resume" | "send" | "confirm", version: number, text = "") =>
    converseAboutShot(id, stage.revision, two.id, command, version, text);
  const vague = run("send", 0, "第二镜更有高级感").thread;
  expect(vague.messages.at(-1)?.text).toContain("光线、构图还是运镜");
  const light = run("send", vague.version, "光线").thread;
  expect(light.messages.at(-1)?.text).toContain("侧光");
  const proposal = run("send", light.version, "柔和自然光").thread;
  expect(run("resume", 0).thread.proposal).toEqual(proposal.proposal);
  const refined = run("send", proposal.version, "换成柔和的侧光，保留商品颜色").thread;
  expect(refined.proposal?.changes[0].after).toContain("柔和的侧光");
  expect(readProduction(id).shots[1]).toEqual(two);
  expect(() => run("confirm", proposal.version)).toThrow("对话已更新");
  const saved = run("confirm", refined.version).draft!;
  expect(saved.shots[0]).toEqual(one);
  expect(saved.shots[1].direction).toContain("柔和的侧光");
  expect(skillHistory(id)).toEqual(expect.arrayContaining([
    expect.objectContaining({ skill: "shot.clarify", status: "需补充", shot: two.id }),
    expect.objectContaining({ skill: "shot.revise", status: "失败" }),
    expect.objectContaining({ skill: "shot.revise", status: "已确认" }),
  ]));
});


it("preserves selected product and scene images in an assistant-created project", () => {
  store().prepare("INSERT INTO assets VALUES (?,?,?,?,?,?)").run("scene-choice", "已审场景图", "scene", "sku", "png", "image/png");
  const id = crypto.randomUUID();
  const result = runCreationAgent(id, 0, { type: "start", accountId: "general", skuId: "sku", refs: ["product", "scene-choice"],
    brief: "开箱体验；出镜人设：店员；受众痛点：小物散乱；要拍的使用动作：收纳；购买引导：查看商品" });
  expect(result.bindings).toContain("已审场景图");
  runCreationAgent(id, result.session.revision, { type: "confirm", concept: 0 });
  expect(readProduction(id).refs).toEqual(["product", "scene-choice"]);
});
