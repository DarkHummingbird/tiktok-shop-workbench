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

it("amends a brief, restores answers per format and pins the operator's pacing choice", () => {
  const db = store();
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO assets VALUES (?,?,?,?,?,?)").run("pace-choice", "自选参考片", "pacing", null, "mp4", "video/mp4");
  const initial = runCreationAgent(id, 0, {type: "start", accountId: "general", skuId: "sku", brief: "开箱体验"});
  const partial = runCreationAgent(id, initial.session.revision, {type: "answer", text: "受众痛点：没有空间；出镜人设：店员"});
  expect(partial.label).toBe("要拍的使用动作");
  const other = runCreationAgent(id, partial.session.revision, {type: "route", format: "remake"});
  const inputs = { opening: "推近", middle: "切到店员", ending: "特写", rewrite: "换成办公室" };
  const amended = runCreationAgent(id, other.session.revision, {type:"amend", inputs, refs:["product"], pacingId:"pace-choice"});
  expect(amended.step).toBe("confirm");
  expect(amended.bindings).toContain("自选参考片");
  expect(() => runCreationAgent(id, amended.session.revision, {type:"amend", inputs, refs:["product"], pacingId:"product"})).toThrow("参考片");
  expect(() => runCreationAgent(id, amended.session.revision, {type:"amend", inputs:{...inputs, problem:"串玩法"}, refs:["product"]})).toThrow("资料字段");
  const previous = runCreationAgent(id, amended.session.revision, {type:"route", format:"ugc"});
  expect(previous.session.inputs).toEqual({presenter:"店员", problem:"没有空间"});
  const restored = runCreationAgent(id, previous.session.revision, {type:"route", format:"remake"});
  expect(restored.session.inputs).toEqual(inputs);
  expect(restored.pacingId).toBe("pace-choice");
  db.prepare("UPDATE dossiers SET facts='PP 材质' WHERE id='sku'").run();
  expect(() => runCreationAgent(id, restored.session.revision, {type:"confirm", concept:0, proof:restored.proof})).toThrow("重新读取");
  expect(() => readProduction(id)).toThrow();
  const refreshed = runCreationAgent(id, 0, {type:"resume"});
  runCreationAgent(id, restored.session.revision, {type:"confirm", concept:1, proof:refreshed.proof});
  expect(readProduction(id).refs).toEqual(["product","pace-choice"]);
  expect(readProduction(id).creative?.skuFacts).toBe("PP 材质");
});

it("discards a shot proposal without changing the draft or leaving an applicable proposal", async () => {
  const { converseAboutShot } = await import("./shot-conversation");
  const id = crypto.randomUUID();
  const ready = runCreationAgent(id, 0, {type:"start", accountId:"general", skuId:"sku",
    brief:"开箱体验；出镜人设：店员；受众痛点：桌面太乱；要拍的使用动作：收纳；购买引导：查看商品"});
  runCreationAgent(id, ready.session.revision, {type:"confirm", concept:0, proof:ready.proof});
  const draft = readProduction(id);
  const saved = saveProduction({...draft, shots:seedStoryboard(draft, workspace().assets.filter(asset => draft.refs.includes(asset.id)))}, draft.revision);
  const shot = saved.shots[0];
  const ask = converseAboutShot(id, saved.revision, shot.id, "send", 0, "更高级");
  expect(ask.thread.choices).toEqual(["光线","构图","运镜"]);
  const proposed = converseAboutShot(id, saved.revision, shot.id, "send", ask.thread.version, "构图：保留环境和留白");
  expect(proposed.thread.proposal).toBeTruthy();
  const kept = converseAboutShot(id, saved.revision, shot.id, "discard", proposed.thread.version, "");
  expect(kept.thread.proposal).toBeUndefined();
  expect(() => converseAboutShot(id, saved.revision, shot.id, "confirm", kept.thread.version, "")).toThrow("修改建议");
  expect(readProduction(id)).toEqual(saved);
});

it("scopes creative preferences per account and SKU, rejects stale writes and keeps old projects intact", async () => {
  const { changePreference, conversationHistory, preferences } = await import("./creative-memory");
  const db = store();
  db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run("other","另一个账号","general","US","中文","分享",0);
  db.prepare("INSERT INTO dossiers SELECT 'otherSku','SECOND','另件商品',category,audience,facts,claims,evidence,guardrails FROM dossiers WHERE id='sku'").run();
  const base = {accountId:"general",skuId:"",version:"",opening:1 as const,direction:"自然光",enabled:1};
  const [account] = changePreference(base,false);
  expect(() => changePreference(base,false)).toThrow("偏好已变化");
  const specific = { ...base, skuId:"sku", opening:null, direction:"包装正面朝向镜头" };
  const product = changePreference(specific,false).find(item => item.skuId)!;
  expect(preferences("other","sku")).toEqual([]);
  expect(preferences("general","otherSku")).toEqual([account]);
  const start = {type:"start" as const, accountId:"general",skuId:"sku",
    brief:"开箱；出镜人设：店员；受众痛点：太乱；要拍的使用动作：收纳；购买引导：看详情"};
  const otherId = crypto.randomUUID();
  expect(runCreationAgent(otherId,0,{ ...start, accountId:"other" }).applied.direction).toBe("");
  const id = crypto.randomUUID();
  const a = runCreationAgent(id,0,start);
  expect(a.concepts?.[0].id).toBe(1);
  expect(a.applied).toMatchObject({direction:specific.direction, opening:1, directionSource:"sku", openingSource:""});
  changePreference({...product,enabled:0},false);
  expect(() => runCreationAgent(id,1,{type:"confirm",concept:0,proof:a.proof})).toThrow("重新读取");
  const b = runCreationAgent(id,0,{type:"resume"});
  expect(b.applied.direction).toBe("自然光");
  const c = runCreationAgent(id,1,{type:"preferences",skip:true});
  expect(c.applied.direction).toBe("");
  expect(c.concepts?.[0].id).toBe(0);
  expect(runCreationAgent(id,0,{type:"resume"}).session.skipPreferences).toBe(true);
  const d = runCreationAgent(id,2,{type:"preferences",skip:false});
  runCreationAgent(id,3,{type:"confirm",concept:0,proof:d.proof});
  const draft = readProduction(id);
  expect(draft.script[0].action).toContain("自然光");
  expect(draft.script[0].action).toContain(a.concepts![1].direction);
  expect(draft.script[0].lineA).not.toContain("自然光");
  const history = conversationHistory("general");
  expect(history.find(row => row.id === id)?.step).toBe("done");
  expect(history.some(row => row.id === otherId)).toBe(false);
  for (const item of preferences("general")) changePreference(item,true);
  expect(preferences("general")).toEqual([]);
  expect(readProduction(id)).toEqual(draft);
});

it("requires the current review version, binds a return to a snapshot shot and clears prior checks", async () => {
  const { POST } = await import("@/app/api/shop/route");
  const { readJob, reviewHistory } = await import("./store");
  const { reviewChecklist } = await import("./review");
  const { reviewContext } = await import("./project-progress");
  const id = crypto.randomUUID();
  const snapshot = {dossier:{category:"general"},production:{id,revision:1,shots:[{id:"one"},{id:"two"}]}};
  const db = store();
  db.prepare("INSERT INTO jobs(id,batchId,accountId,status,mode,quoted,snapshot,created,updated) VALUES (?,?,'general','review','mock',0,?,'',1)")
    .run(id,id,JSON.stringify(snapshot));
  db.prepare("INSERT INTO productions VALUES (?,?,?)").run(id,1,JSON.stringify(snapshot.production));
  const checks = Object.keys(reviewChecklist("general"));
  const decide = (expectedUpdated:number, status:string, shotId?:string, list=checks) =>
    POST(new Request("http://localhost/api/shop",{method:"POST",headers:{host:"localhost","content-type":"application/json"},
      body: JSON.stringify({action:"review",id,expectedUpdated,status,shotId,checks:list,note:"核对包装"})}));
  expect((await decide(1,"approved")).ok).toBe(true);
  const approved = readJob(id);
  expect(approved.reviewChecks).toEqual(checks);
  expect((await decide(1,"rejected","two")).ok).toBe(false);
  expect((await decide(approved.updated,"rejected","unknown")).ok).toBe(false);
  expect((await decide(approved.updated,"rejected","two")).ok).toBe(true);
  const returned = readJob(id);
  expect(returned.reviewChecks).toBeUndefined();
  expect(reviewContext([returned])[id].target).toBe("two");
  expect((await decide(returned.updated,"approved","",[])).ok).toBe(false);
  expect(reviewHistory(id)).toHaveLength(2);
  expect(reviewHistory(id)[0]).toMatchObject({shotId:"two",ordinal:2});
});
