import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getDataDir } from "@/lib/paths";
import { budgetAllows, categories, compilePrompt, type Account, type Asset, type Dossier, type Format } from "./compiler";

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
};
export type Job = {
  id: string; batchId: string; accountId: string; status: Status; mode: Mode; quoted: number;
  actual: number | null; remoteId: string | null; snapshot: Snapshot; note: string;
  reviewChecks?: string[];
  archived?: boolean; error: string; created: string; updated: number;
};
type JobRow = Omit<Job, "snapshot"> & { snapshot: string; checksJson?: string };

export const model = "bytedance/seedance-2.0/reference-to-video";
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
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, batchId TEXT NOT NULL, accountId TEXT NOT NULL REFERENCES accounts(id),
      status TEXT NOT NULL, mode TEXT NOT NULL, quoted INTEGER NOT NULL, actual INTEGER,
      remoteId TEXT, snapshot TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '',
      created TEXT NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS campaign_metrics (id TEXT PRIMARY KEY REFERENCES jobs(id), payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS product_research (skuId TEXT PRIMARY KEY REFERENCES dossiers(id), comments TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS job_reviews (id TEXT PRIMARY KEY REFERENCES jobs(id), checks TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS creation_sessions (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS creation_skill_runs (id INTEGER PRIMARY KEY, scope TEXT NOT NULL, shot TEXT, skill TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS creation_skill_scope ON creation_skill_runs(scope,id);
    CREATE TABLE IF NOT EXISTS shot_conversations (project TEXT NOT NULL, shot TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(project,shot));
    CREATE TABLE IF NOT EXISTS account_profiles (id TEXT PRIMARY KEY REFERENCES accounts(id), payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS asset_tags (id TEXT PRIMARY KEY REFERENCES assets(id), tag TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS asset_probes (id TEXT PRIMARY KEY REFERENCES assets(id), duration REAL NOT NULL, audio INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS productions (
      id TEXT PRIMARY KEY, revision INTEGER NOT NULL, draft TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shop_archives (kind TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(kind,id));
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

export function paidConfig() {
  const apiKey = process.env.SHOP_ATLAS_API_KEY?.trim();
  const rawRate = process.env.SHOP_ATLAS_CENTS_PER_SECOND ?? "";
  const rate = /^[1-9]\d{0,3}$/.test(rawRate) ? Number(rawRate) : 0;
  return process.env.SHOP_ENABLE_ATLAS === "1" && apiKey && rate ? { apiKey, rate } : null;
}

export function readJob(id: string) {
  const row = store().prepare("SELECT jobs.*, job_reviews.checks AS checksJson FROM jobs LEFT JOIN job_reviews USING(id) WHERE id = ?").get(id) as JobRow | undefined;
  if (!row) throw new Error("找不到任务");
  return decodeJob(row);
}

function decodeJob(row: JobRow): Job {
  const { checksJson, ...job } = row;
  return { ...job, snapshot: JSON.parse(job.snapshot), ...(checksJson && { reviewChecks: JSON.parse(checksJson) }) };
}

export function workspace() {
  const db = store();
  const workspaceKey = createHash("sha256").update(commerceDir()).digest("hex").slice(0, 16);
  return {
    workspaceKey,
    accounts: db.prepare(`SELECT accounts.*, account_profiles.payload AS profileJson, COALESCE((
      SELECT SUM(COALESCE(actual, quoted)) FROM jobs WHERE accountId = accounts.id
    ), 0) AS committed FROM accounts LEFT JOIN account_profiles USING(id) ORDER BY accounts.rowid`).all().map(row => {
      const account = accountRow(row);
      const legacyName = { clothing: "服装账号", food: "食品账号", general: "百货账号" }[account.category];
      const needsName = account.id === account.category && account.name === legacyName;
      return { ...account, name: needsName ? `待命名账号（${categories[account.category].label}）` : account.name, needsName };
    }),
    dossiers: db.prepare("SELECT * FROM dossiers ORDER BY rowid DESC").all() as Dossier[],
    assets: db.prepare(`SELECT assets.*, asset_probes.duration, asset_probes.audio, asset_tags.tag FROM assets LEFT JOIN asset_probes USING(id) LEFT JOIN asset_tags USING(id) ORDER BY assets.rowid DESC`).all() as Asset[],
    jobs: (db.prepare("SELECT jobs.*, job_reviews.checks AS checksJson, EXISTS(SELECT 1 FROM shop_archives WHERE kind='job' AND shop_archives.id=jobs.id) AS archived FROM jobs LEFT JOIN job_reviews USING(id) ORDER BY jobs.rowid DESC").all() as JobRow[]).map(decodeJob),
    serverTime: Date.now(),
    atlasRate: paidConfig()?.rate ?? null,
  };
}

function accountRow(row: unknown) {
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
  const db = store();
  return db.transaction(() => {
    const existing = db.prepare("SELECT id FROM jobs WHERE batchId = ? ORDER BY rowid").all(batchId) as { id: string }[];
    if (existing.length) return existing.map(job => job.id);
    const config = paidConfig();
    if (mode === "atlas" && !config) throw new Error("Atlas 实际生成未启用");
    if (brief.refs.some(id => db.prepare("SELECT 1 FROM assets WHERE id=? AND role IN ('footage','external','voiceover')").get(id))) throw new Error("视频和配音素材请选择视频创作的逐镜剪辑");
    const snapshots = compileBatch(brief);
    const quoted = mode === "atlas" ? config!.rate * brief.duration : 0;
    const perJob = snapshots[0].account.profile?.jobCap;
    if (perJob && quoted > perJob) throw new Error("单条任务预估超过账号上限");
    if (confirmedTotal !== quoted * brief.count) throw new Error("费用已变化，请重新确认");
    const { total } = db.prepare("SELECT COALESCE(SUM(COALESCE(actual,quoted)),0) AS total FROM jobs WHERE accountId = ?")
      .get(brief.accountId) as { total: number };
    if (!budgetAllows(total, quoted * brief.count, snapshots[0].account.cap)) throw new Error("超出账号预算");
    const insert = db.prepare(`INSERT INTO jobs
      (id,batchId,accountId,status,mode,quoted,actual,snapshot,created,updated)
      VALUES (?,?,?,'queued',?,?,?,?,?,?)`);
    return snapshots.map(snapshot => {
      const id = crypto.randomUUID();
      insert.run(id, batchId, brief.accountId, mode, quoted, mode === "mock" ? 0 : null,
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
