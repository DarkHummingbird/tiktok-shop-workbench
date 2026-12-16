import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getDataDir } from "@/lib/paths";
import { categories, compilePrompt, type Account, type Asset, type Dossier, type Format } from "./compiler";

import type { TimelineCut } from "./timeline";
import type { StudioCut } from "./studio";
import type { Production } from "./storyboard";

export { recoveryDelayMs } from "./compiler";

export type Mode = "mock" | "atlas";
export type Status = "queued" | "working" | "submitting" | "submitted" | "uncertain" | "review" | "approved" | "rejected" | "failed";
export type Snapshot = ReturnType<typeof compilePrompt> & {
  account: Account; dossier: Dossier; format: Format; duration: number; variant: number;
  production?: Production;
  studioCut?: StudioCut;
  timelineCut?: TimelineCut;
  visionReport?: import("./vision-report").VisionReport;
};
export type Job = {
  id: string; batchId: string; accountId: string; status: Status; mode: Mode; quoted: number;
  actual: number | null; remoteId: string | null; snapshot: Snapshot; note: string;
  submission?: number; reviewChecks?: string[];
  archived?: boolean; error: string; created: string; updated: number;
};
type JobRow = Omit<Job, "snapshot"> & { snapshot: string; checksJson?: string };


export const restoreRoot = () => join(getDataDir(), "shop-restores");
export const restoreMarker = () => join(getDataDir(), "shop-active-restore");
export let activeRestore = "";
let directory: string | undefined;
let dataRoot: string | undefined;
export function commerceDir() {
  const root = getDataDir();
  if (directory && root === dataRoot) return directory;
  dataRoot = root;
  const marker = restoreMarker();
  const candidate = existsSync(marker) ? readFileSync(marker, "utf8").trim() : "";
  activeRestore = candidate;
  if (!candidate) directory = join(getDataDir(), "shop-workbench");
  else {
    if (!/^[0-9a-f-]{36}$/.test(candidate)) throw new Error("Shop 恢复配置无效");
    directory = join(restoreRoot(), candidate);
    if (!existsSync(join(directory, "workbench.sqlite"))) {
      directory = undefined;
      throw new Error("找不到选定的 Shop 恢复数据");
    }
  }
  return directory;
}
let connection: Database.Database | undefined;

export function store() {
  if (connection) return connection;
  mkdirSync(commerceDir(), { recursive: true });
  const db = new Database(join(commerceDir(), "workbench.sqlite"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
      market TEXT NOT NULL, language TEXT NOT NULL, voice TEXT NOT NULL, cap INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dossiers (
      id TEXT PRIMARY KEY, sku TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
      category TEXT NOT NULL, audience TEXT NOT NULL, facts TEXT NOT NULL, claims TEXT NOT NULL,
      evidence TEXT NOT NULL, guardrails TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, skuId TEXT REFERENCES dossiers(id),
      extension TEXT NOT NULL, mime TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS product_images (
      id TEXT PRIMARY KEY, requestId TEXT NOT NULL, skuId TEXT NOT NULL REFERENCES dossiers(id),
      sourceId TEXT NOT NULL REFERENCES assets(id), parentId TEXT REFERENCES product_images(id),
      kind TEXT NOT NULL, style TEXT NOT NULL, layout TEXT NOT NULL, brief TEXT NOT NULL, prompt TEXT NOT NULL, planSlot TEXT,
      directory TEXT NOT NULL, file TEXT NOT NULL, review TEXT NOT NULL, note TEXT NOT NULL,
      assetId TEXT REFERENCES assets(id), created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS product_image_finals (
      skuId TEXT NOT NULL REFERENCES dossiers(id), slot TEXT NOT NULL, imageId TEXT NOT NULL REFERENCES product_images(id),
      PRIMARY KEY(skuId,slot)
    );
    CREATE INDEX IF NOT EXISTS product_images_sku ON product_images(skuId);
    CREATE INDEX IF NOT EXISTS product_images_request ON product_images(requestId);
    CREATE TABLE IF NOT EXISTS shop_spend (
      id TEXT PRIMARY KEY, accountId TEXT REFERENCES accounts(id), skuId TEXT NOT NULL, projectId TEXT,
      kind TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, mode TEXT NOT NULL,
      estimateCny REAL, actualCny REAL, cents INTEGER NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS shop_spend_account ON shop_spend(accountId);
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, batchId TEXT NOT NULL, accountId TEXT NOT NULL REFERENCES accounts(id),
      status TEXT NOT NULL, mode TEXT NOT NULL, quoted INTEGER NOT NULL, actual INTEGER,
      remoteId TEXT, snapshot TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '',
      created TEXT NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS campaign_metrics (id TEXT PRIMARY KEY REFERENCES jobs(id), payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS product_research (skuId TEXT PRIMARY KEY REFERENCES dossiers(id), comments TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS job_reviews (id TEXT PRIMARY KEY REFERENCES jobs(id), checks TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS creative_preferences (
      accountId TEXT NOT NULL REFERENCES accounts(id), skuId TEXT NOT NULL,
      opening INTEGER, direction TEXT NOT NULL, enabled INTEGER NOT NULL, updated INTEGER NOT NULL,
      version TEXT NOT NULL, PRIMARY KEY(accountId,skuId)
    );
    CREATE TABLE IF NOT EXISTS creation_sessions (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS story_repairs (
      project TEXT NOT NULL, revision INTEGER NOT NULL, edits TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(project, revision)
    );
    CREATE TABLE IF NOT EXISTS creation_skill_runs (id INTEGER PRIMARY KEY, scope TEXT NOT NULL, shot TEXT, skill TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS creation_skill_scope ON creation_skill_runs(scope,id);
    CREATE TABLE IF NOT EXISTS shot_conversations (project TEXT NOT NULL, shot TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(project,shot));
    CREATE TABLE IF NOT EXISTS account_profiles (id TEXT PRIMARY KEY REFERENCES accounts(id), payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS presenter_profiles (id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE, persona TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS asset_tags (id TEXT PRIMARY KEY REFERENCES assets(id), tag TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS asset_probes (id TEXT PRIMARY KEY REFERENCES assets(id), duration REAL NOT NULL, audio INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS productions (
      id TEXT PRIMARY KEY, revision INTEGER NOT NULL, draft TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_archives (kind TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(kind,id));
    CREATE TABLE IF NOT EXISTS vision_reviews (
      id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES productions(id), fingerprint TEXT NOT NULL, payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS vision_by_project ON vision_reviews(project,fingerprint);
    CREATE TABLE IF NOT EXISTS script_reviews (
      id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES productions(id), revision INTEGER NOT NULL,
      payload TEXT NOT NULL, UNIQUE(projectId, revision)
    );
    CREATE TABLE IF NOT EXISTS timeline_versions (
      id TEXT PRIMARY KEY, draftId TEXT NOT NULL REFERENCES productions(id), shotId TEXT NOT NULL, payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS commerce_timeline ON timeline_versions(draftId,shotId);
    CREATE TABLE IF NOT EXISTS timeline_review_confirmations (
      draftId TEXT NOT NULL REFERENCES productions(id), versionId TEXT NOT NULL REFERENCES timeline_versions(id),
      signature TEXT NOT NULL, PRIMARY KEY (draftId,versionId)
    );
    CREATE TABLE IF NOT EXISTS timeline_selections (
      draftId TEXT NOT NULL REFERENCES productions(id), shotId TEXT NOT NULL,
      versionId TEXT NOT NULL REFERENCES timeline_versions(id), history TEXT NOT NULL,
      PRIMARY KEY (draftId,shotId)
    );
    CREATE TABLE IF NOT EXISTS media_video_tasks (
      id TEXT PRIMARY KEY, draftId TEXT NOT NULL REFERENCES productions(id),
      shotId TEXT NOT NULL, payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS media_video_project ON media_video_tasks(draftId);
    CREATE TABLE IF NOT EXISTS shop_task_events (
      id TEXT PRIMARY KEY, taskId TEXT NOT NULL, kind TEXT NOT NULL,
      status TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS shop_task_events_task ON shop_task_events(taskId,id);
    CREATE TABLE IF NOT EXISTS job_review_history (
      id TEXT PRIMARY KEY, jobId TEXT NOT NULL, revision INTEGER,
      status TEXT NOT NULL, note TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS review_targets (
      historyId TEXT PRIMARY KEY REFERENCES job_review_history(id), shotId TEXT NOT NULL, ordinal INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS job_review_history_job ON job_review_history(jobId,created);
    CREATE TABLE IF NOT EXISTS studio_outputs (
      draftId TEXT NOT NULL REFERENCES productions(id), scope TEXT NOT NULL, step TEXT NOT NULL,
      signature TEXT NOT NULL, token TEXT NOT NULL, PRIMARY KEY (draftId,scope,step,signature)
    );
    CREATE TABLE IF NOT EXISTS production_variants (
      baseId TEXT NOT NULL REFERENCES productions(id), variantId TEXT PRIMARY KEY REFERENCES productions(id)
    );
    CREATE INDEX IF NOT EXISTS commerce_batch ON jobs(batchId);
    CREATE INDEX IF NOT EXISTS commerce_account ON jobs(accountId);
  `);
  if (!(db.prepare("PRAGMA table_info(product_images)").all() as { name: string }[]).some(column => column.name === "planSlot")) {
    db.exec("ALTER TABLE product_images ADD COLUMN planSlot TEXT");
  }
  if (!(db.prepare("PRAGMA table_info(product_images)").all() as { name: string }[]).some(column => column.name === "media")) {
    db.exec("ALTER TABLE product_images ADD COLUMN media TEXT");
  }
  if (!(db.prepare("PRAGMA table_info(studio_outputs)").all() as { name: string }[]).some(column => column.name === "media")) {
    db.exec("ALTER TABLE studio_outputs ADD COLUMN media TEXT");
  }
  connection = db;
  return db;
}

export function readJob(id: string) {
  const row = store().prepare("SELECT jobs.*, job_reviews.checks AS checksJson FROM jobs LEFT JOIN job_reviews USING(id) WHERE id = ?").get(id) as JobRow | undefined;
  if (!row) throw new Error("找不到任务");
  const job = decodeJob(row);
  if (job.snapshot.production) {
    const { ordinal } = store().prepare(`SELECT count(*) AS ordinal FROM jobs WHERE rowid <= (SELECT rowid FROM jobs WHERE id=?)
      AND json_extract(snapshot,'$.production.id')=?`).get(id, job.snapshot.production.id) as { ordinal: number };
    job.submission = ordinal;
  }
  return job;
}

function decodeJob(row: JobRow): Job {
  const { checksJson, ...job } = row;
  return { ...job, snapshot: JSON.parse(job.snapshot), ...(job.status === "approved" && checksJson && { reviewChecks: JSON.parse(checksJson) }) };
}

// Count frozen submissions before filtering or paging. Draft revisions do not identify cuts.
function numberedJobs(rows: JobRow[]) {
  const counters = new Map<string, number>();
  return rows.map(row => {
    const job = decodeJob(row);
    const id = job.snapshot.production?.id;
    if (id) {
      job.submission = (counters.get(id) ?? 0) + 1;
      counters.set(id, job.submission);
    }
    return job;
  }).reverse();
}

export function workspaceAccounts() {
  const db = store();
  return db.prepare(`SELECT accounts.*, account_profiles.payload AS profileJson, COALESCE((
      SELECT SUM(COALESCE(actual, quoted)) FROM jobs WHERE accountId = accounts.id
    ), 0) + COALESCE((SELECT SUM(cents) FROM shop_spend WHERE accountId=accounts.id),0) AS committed FROM accounts LEFT JOIN account_profiles USING(id) ORDER BY accounts.rowid`).all().map(row => {
      const account = accountRow(row);
      const legacyName = { clothing: "服装账号", food: "食品账号", general: "百货账号" }[account.category];
      const needsName = account.id === account.category && account.name === legacyName;
      return { ...account, name: needsName ? `待命名账号（${categories[account.category].label}）` : account.name, needsName };
    });
}

export function workspace() {
  const db = store();
  const workspaceKey = createHash("sha256").update(commerceDir()).digest("hex").slice(0, 16);
  return {
    workspaceKey,
    accounts: workspaceAccounts(),
    dossiers: db.prepare("SELECT * FROM dossiers ORDER BY rowid DESC").all() as Dossier[],
    assets: db.prepare(`SELECT assets.*, asset_probes.duration, asset_probes.audio, asset_tags.tag, presenter_profiles.persona, product_images.kind AS imageKind
      FROM assets LEFT JOIN asset_probes USING(id) LEFT JOIN asset_tags USING(id)
      LEFT JOIN presenter_profiles USING(id) LEFT JOIN product_images ON product_images.id = assets.id AND product_images.assetId = assets.id
      ORDER BY assets.rowid DESC`).all() as Asset[],
    jobs: numberedJobs(db.prepare("SELECT jobs.*, job_reviews.checks AS checksJson, EXISTS(SELECT 1 FROM shop_archives WHERE kind='job' AND shop_archives.id=jobs.id) AS archived FROM jobs LEFT JOIN job_reviews USING(id) ORDER BY jobs.rowid").all() as JobRow[]),
    serverTime: Date.now(),
    temporaryPreview: process.env.SHOP_TEMPORARY_PREVIEW === "1",
    liveMediaEnabled: process.env.SHOP_LIVE_MEDIA === "1",
  };
}

export function recordTaskEvent(taskId: string, kind: string, status: string, detail = "") {
  store().prepare("INSERT INTO shop_task_events VALUES (?,?,?,?,?,?)")
    .run(crypto.randomUUID(), taskId, kind, status, detail.slice(0, 1000), Date.now());
}

export function taskEvents(taskId: string) {
  return store().prepare("SELECT kind,status,detail,created FROM shop_task_events WHERE taskId=? ORDER BY created DESC LIMIT 50").all(taskId);
}

export function reviewHistory(jobId: string) {
  return store().prepare("SELECT revision,status,note,created,t.shotId,t.ordinal FROM job_review_history h LEFT JOIN review_targets t ON t.historyId=h.id WHERE jobId=? ORDER BY h.rowid DESC LIMIT 50").all(jobId);
}

export function accountRow(row: unknown) {
  const { profileJson, ...account } = row as Account & { committed: number; profileJson: string | null };
  return { ...account, ...(profileJson && { profile: JSON.parse(profileJson) as Account["profile"] }) };
}

export type Brief = { accountId: string; skuId: string; refs: string[]; format: Format; duration: number; count: number };

function compileBatch(brief: Brief) {
  const db = store();
  const account = db.prepare("SELECT accounts.*, account_profiles.payload AS profileJson FROM accounts LEFT JOIN account_profiles USING(id) WHERE id = ?").get(brief.accountId);
  const dossier = db.prepare("SELECT * FROM dossiers WHERE id = ?").get(brief.skuId) as Dossier | undefined;
  if (!account || !dossier) throw new Error("请选择有效账号和商品");
  const assets = brief.refs.map(id => {
    const asset = db.prepare("SELECT assets.*, asset_probes.duration, asset_probes.audio, asset_tags.tag FROM assets LEFT JOIN asset_probes USING(id) LEFT JOIN asset_tags USING(id) WHERE id = ?").get(id) as Asset | undefined;
    if (!asset || (asset.skuId && asset.skuId !== dossier.id)) throw new Error("参考素材不存在或属于其他 SKU");
    return asset;
  });
  return Array.from({ length: brief.count }, (_, i): Snapshot => ({
    account: accountRow(account), dossier, format: brief.format, duration: brief.duration, variant: i + 1,
    ...compilePrompt(accountRow(account), dossier, brief.format, assets, brief.duration, i + 1),
  }));
}

export const previewBatch = compileBatch;

export function createBatch(brief: Brief, batchId: string, mode: Mode, confirmedTotal: number) {
  if (mode !== "mock") throw new Error("批量试做仅支持本地模拟");
  const db = store();
  return db.transaction(() => {
    const existing = db.prepare("SELECT id FROM jobs WHERE batchId = ? ORDER BY rowid").all(batchId) as { id: string }[];
    if (existing.length) return existing.map(job => job.id);
    if (brief.refs.some(id => db.prepare("SELECT 1 FROM assets WHERE id=? AND role IN ('footage','external','voiceover')").get(id))) throw new Error("视频和配音素材请选择视频创作的逐镜剪辑");
    const snapshots = compileBatch(brief);
    if (confirmedTotal !== 0) throw new Error("费用已变化，请重新确认");
    const insert = db.prepare(`INSERT INTO jobs
      (id,batchId,accountId,status,mode,quoted,actual,snapshot,created,updated)
      VALUES (?,?,?,'queued',?,?,?,?,?,?)`);
    return snapshots.map(snapshot => {
      const id = crypto.randomUUID();
      insert.run(id, batchId, brief.accountId, mode, 0, 0,
        JSON.stringify(snapshot), new Date().toISOString(), Date.now());
      return id;
    });
  }).immediate();
}

export function assetPath(asset: Asset) {
  return join(commerceDir(), "assets", `${asset.id}.${asset.extension}`);
}
export function jobPath(id: string) {
  return join(commerceDir(), "videos", `${id}.mp4`);
}
