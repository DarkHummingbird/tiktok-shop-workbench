import type { Account } from "./compiler";
import type { TextKind } from "./agent-text";
import { modelBudget, modelLedgerCents } from "./budget";
import { store, workspaceAccounts } from "./store";

type Scope = { accountId?: string; skuId: string; projectId?: string };
type Provider = { provider: string; model: string; mode: "live" | "fixture" };
type Kind = "商品图" | "商品图编辑" | "首帧" | "逐镜视频" | TextKind | "商品图识别" | "商品建档识图";
export type Spend = Provider & {
  id: string; accountId: string | null; skuId: string; projectId: string | null; created: number;
  kind: Kind; estimateCny: number | null; actualCny: number | null; cents: number;
  inProgress?: number;
  state: "fixture" | "pending" | "calculated" | "settled" | "cancelled";
};

export function spendAccount(scope: Scope) {
  const row = store().prepare(`SELECT a.id,a.cap,p.payload,
      COALESCE((SELECT SUM(COALESCE(actual,quoted)) FROM jobs WHERE accountId=a.id),0) +
      COALESCE((SELECT SUM(cents) FROM shop_spend WHERE accountId=a.id),0) AS committed
      FROM accounts a JOIN dossiers d ON a.category=d.category LEFT JOIN account_profiles p ON p.id=a.id
      WHERE a.id=? AND d.id=?`).get(scope.accountId ?? "", scope.skuId) as
      {id:string; cap:number; committed:number; payload:string|null} | undefined;
  if (!row) return;
  const profile: Account["profile"] = row.payload ? JSON.parse(row.payload) : undefined;
  return { id: row.id, cap: row.cap, committed: row.committed, profile };
}

// Reserve before sending. No reply is not evidence that the provider charged zero.
export function reserveSpend(id: string, kind: Kind, scope: Scope, choice: Provider, estimate?: { upper: number }) {
  const db = store();
  const live = choice.mode === "live";
  db.transaction(() => {
    if (db.prepare("SELECT 1 FROM shop_spend WHERE id=?").get(id)) throw new Error("已有同一请求的费用记录，请先核对原任务");
    if (live && !estimate) throw new Error("缺少模型单价，请先在 API 与模型中设置价格");
    let hold = 0;
    // Only intake can charge an explicit account before a SKU or category exists.
    const account = kind === "商品建档识图" && !scope.skuId && !scope.projectId
      ? workspaceAccounts().find(a => a.id === scope.accountId)
      : spendAccount(scope);
    if (live) {
      if (!account) throw new Error("请先选择与商品品类相符的费用账号");
      const check = modelBudget(account, estimate!.upper);
      if (check.error) throw new Error(check.error);
      hold = check.hold;
    }
    db.prepare("INSERT INTO shop_spend VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id, account?.id ?? null,
      scope.skuId, scope.projectId ?? null, kind, choice.provider, choice.model, choice.mode,
      estimate?.upper ?? null, live ? null : 0, hold, live ? "pending" : "fixture", Date.now());
  }).immediate();
}

const activeVideo = `EXISTS(SELECT 1 FROM media_video_tasks v WHERE v.id=substr(shop_spend.id,7)
  AND shop_spend.kind='逐镜视频' AND json_extract(v.payload,'$.status') IN ('queued','running','submitting'))`;

export function finishSpend(id: string, amount: number, state: "calculated" | "settled" | "cancelled") {
  const db = store();
  const result = db.prepare(`UPDATE shop_spend SET actualCny=?, cents=?, state=? WHERE id=? AND mode='live'
    AND (state='pending' OR (state='calculated' AND ?='settled'))
    AND (? <> 'settled' OR NOT ${activeVideo})`).run(amount, modelLedgerCents(amount), state, id, state, state);
  if (state === "settled" && !result.changes) throw new Error("记录已核对、仍在生成或不存在，请刷新费用记录");
}

export function spending() {
  return store().prepare(`SELECT *, ${activeVideo} AS inProgress FROM shop_spend ORDER BY rowid DESC`).all() as Spend[];
}

// Attribute only direct requests. A shared product image may be reused by many projects.
export function projectSpending(projectId: string) {
  const rows = store().prepare(`SELECT *, ${activeVideo} AS inProgress FROM shop_spend
    WHERE projectId=? ORDER BY rowid DESC`).all(projectId) as Spend[];
  const total = (state: Spend["state"]) => rows.filter(row => row.state === state)
    .reduce((sum, row) => sum + (row.actualCny ?? 0), 0);
  return {
    rows, settled:total("settled"), calculated:total("calculated"),
    reservedCents: rows.filter(row => row.state === "pending").reduce((sum, row) => sum + row.cents, 0),
  };
}
