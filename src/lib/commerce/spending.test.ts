// @vitest-environment node
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { store, workspace } from "./store";
import { reserveSpend, finishSpend, spending } from "./spending";
import { deliveryKind, deliveryFilename } from "./delivery-label";
import type { Job } from "./store";

const path = mkdtempSync(join(tmpdir(), "shop-spending-"));
const model = { provider: "example", model: "offline", mode: "live" } as const;
const scope = { accountId: "one", skuId: "box" };
beforeAll(() => {
  vi.stubEnv("APP_DATA_DIR", path);
  const db = store();
  for (const id of ["one", "two"]) db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run(id, id, "general", "US", "English", "sample", 100);
  db.prepare("INSERT INTO dossiers VALUES (?,?,?,?,?,?,?,?,?)").run("box","BOX","收纳盒","general","","","","","");
});
afterAll(() => { store().close(); vi.unstubAllEnvs(); rmSync(path, { recursive: true, force: true }); });

it("shares account reservations across model types and Atlas, retaining holds on ambiguous results", () => {
  const db = store();
  const used = () => workspace().accounts.find(a => a.id === "one")!.committed;
  db.prepare("INSERT INTO jobs (id,batchId,accountId,status,mode,quoted,snapshot,created,updated) VALUES ('t','b','one','queued','atlas',25,'{}','',0)").run();
  expect(() => reserveSpend("missing", "脚本评审", scope, model)).toThrow("单价");
  expect(() => reserveSpend("wrong", "商品图", { ...scope, accountId: "" }, model, { upper: 1 })).toThrow("账号");
  reserveSpend("frame", "首帧", scope, model, { upper: 4 });
  expect(used()).toBe(85);
  expect(() => reserveSpend("frame", "首帧", scope, model, { upper: 1 })).toThrow("同一请求");
  expect(() => reserveSpend("video", "逐镜视频", scope, model, { upper: 2 })).toThrow("预算");
  reserveSpend("sim", "商品图", scope, { ...model, mode: "fixture" }, { upper: 999 });
  expect(used()).toBe(85);
  expect(workspace().accounts.find(a => a.id === "two")!.committed).toBe(0);
  finishSpend("frame", .5, "calculated");
  expect(used()).toBe(33);
  finishSpend("frame", 1, "settled");
  finishSpend("frame", 0, "calculated");
  expect(used()).toBe(40);
  expect(() => finishSpend("frame", 0, "settled")).toThrow("已核对");
  expect(spending()).toHaveLength(2);
  db.prepare("INSERT INTO account_profiles VALUES (?,?)").run("one", JSON.stringify({jobCap: 10}));
  expect(() => reserveSpend("limit", "逐镜视频", scope, model, { upper: 1 })).toThrow("单条");
});

it("does not let a running video release its hold via early reconciliation", () => {
  const db = store();
  db.prepare("INSERT INTO productions VALUES (?,?,?)").run("test-project", 1, "{}");
  db.prepare("INSERT INTO media_video_tasks VALUES (?,?,?,?)").run("active", "test-project", "shot", JSON.stringify({ status: "running" }));
  reserveSpend("video:active", "逐镜视频", { ...scope, accountId: "two", projectId: "test-project" }, model, { upper: 1 });
  expect(spending().find(item => item.id === "video:active")?.inProgress).toBe(1);
  expect(() => finishSpend("video:active", 0, "settled")).toThrow("仍在生成");
  db.prepare("UPDATE media_video_tasks SET payload=? WHERE id=?").run(JSON.stringify({status: "obsolete"}), "active");
  finishSpend("video:active", 0, "settled");
  expect(spending().find(item => item.id === "video:active")?.state).toBe("settled");
});

it("uses frozen source intent and a safe shared download stem", () => {
  const job = { id: "abc12345", mode: "mock", submission: 3, snapshot: { account: { name: "a/b" },
    production: {title:"镜头?一"}, dossier: {sku: "A"}, timelineCut: {clips:[{source:"image", purpose:"placeholder"}]} } } as Job;
  expect(deliveryKind(job)).toBe("样片");
  expect(deliveryFilename(job, "mp4")).toBe("a-b_A_镜头-一_样片_送审03_abc12345.mp4");
  job.snapshot.timelineCut!.clips[0].purpose = "still";
  expect(deliveryKind(job)).toBe("成片");
  delete job.snapshot.timelineCut!.clips[0].purpose;
  expect(deliveryKind(job)).toBe("来源待核对");
});

it("separates project holds, calculated and settled spend without counting shared assets or fixtures", async () => {
  const {projectSpending} = await import("./spending");
  const project = { ...scope, accountId:"two", projectId:"expense-test" };
  reserveSpend("direct-1","首帧", project, model,{upper:0.2});
  finishSpend("direct-1",.1,"settled");
  reserveSpend("direct-2","脚本评审", project, model,{upper:0.5});
  finishSpend("direct-2",.3,"calculated");
  reserveSpend("direct-3","逐镜视频", project, model,{upper:0.4});
  reserveSpend("direct-4","逐镜视频", project, {...model,mode:"fixture"},{upper:40});
  reserveSpend("shared-cost","商品图", {...scope,accountId:"two"}, model,{upper:1});
  const ledger = projectSpending(project.projectId);
  expect(ledger.rows).toHaveLength(4);
  expect(ledger.reservedCents).toBeGreaterThan(0);
  expect(ledger.settled).toBe(.1);
  expect(ledger.calculated).toBe(.3);
});

it("keeps sub-cent-equivalent RMB limits distinct from unlimited and guards the cumulative hold", () => {
  const db = store();
  const accountId = "yuan";
  const order = { ...scope, accountId };
  db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)").run(accountId, accountId, "general", "US", "English", "sample", 15);
  const limits = (capFen: number, jobCapFen: number) =>
    db.prepare("INSERT OR REPLACE INTO account_profiles VALUES (?,?)").run(accountId, JSON.stringify({ capFen, jobCapFen }));
  limits(100, 1);
  expect(() => reserveSpend("tiny", "商品图", order, model, { upper: .01 })).toThrow("单条");
  limits(100, 0);
  reserveSpend("yuan-ok", "商品图", order, model, { upper: .6 });
  expect(() => reserveSpend("yuan-over", "商品图", order, model, { upper: .5 })).toThrow("预算");
  finishSpend("yuan-ok", 0, "settled");
  limits(0, 0);
  expect(() => reserveSpend("yuan-off", "商品图", order, model, { upper: .01 })).toThrow("预算");
});
