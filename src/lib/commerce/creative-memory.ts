import { randomUUID } from "node:crypto";
import { store } from "./store";
import type { Format } from "./compiler";

// An empty SKU means a default for one account. No global defaults or inferred claims.
export type Preference = {
  accountId: string; skuId: string; opening: 0 | 1 | null; direction: string;
  enabled: number; updated: number; version: string;
};

export function preferences(accountId: string, skuId?: string) {
  const db = store();
  if (skuId === undefined) return db.prepare("SELECT * FROM creative_preferences WHERE accountId=? ORDER BY skuId='' DESC, updated DESC")
    .all(accountId) as Preference[];
  return db.prepare("SELECT * FROM creative_preferences WHERE accountId=? AND skuId IN ('',?) ORDER BY skuId DESC")
    .all(accountId, skuId) as Preference[];
}

export function changePreference(input: Omit<Preference, "updated">, remove: boolean) {
  const db = store();
  const {accountId, skuId, opening, enabled, version} = input;
  const direction = input.direction.trim();
  return db.transaction(() => {
    if (!db.prepare("SELECT 1 FROM accounts a WHERE id=? AND (?='' OR EXISTS (SELECT 1 FROM dossiers d WHERE d.id=? AND a.category=d.category))")
      .get(accountId, skuId, skuId)) throw new Error("请核对账号与商品品类");
    const previous = preferences(accountId, skuId).find(row => row.skuId === skuId);
    if ((previous?.version ?? "") !== version) throw new Error("偏好已变化，请刷新后核对");
    if (remove) {
      if (!previous) throw new Error("找不到这条偏好");
      db.prepare("DELETE FROM creative_preferences WHERE accountId=? AND skuId=?").run(accountId, skuId);
    } else {
      if (opening === null && !direction) throw new Error("请选择常用开场或填写拍摄要求");
      db.prepare(`INSERT INTO creative_preferences VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(accountId,skuId) DO UPDATE SET opening=excluded.opening,direction=excluded.direction,
        enabled=excluded.enabled,updated=excluded.updated,version=excluded.version`)
        .run(accountId, skuId, opening, direction, enabled, Date.now(), randomUUID());
    }
    return preferences(accountId);
  }).immediate();
}

export function resolvePreferences(rows: Preference[], skip: boolean) {
  const active = skip ? [] : rows.filter(row => row.enabled);
  const angle = active.find(row => row.opening !== null);
  const camera = active.find(row => row.direction);
  return { opening: angle?.opening ?? null, direction: camera?.direction ?? "",
    openingSource: angle?.skuId, directionSource: camera?.skuId };
}

export type ConversationSummary = {
  id: string; accountId: string; skuId: string; brief: string; format?: Format;
  projectId?: string; updated?: number; step?: string;
};

export function conversationHistory(accountId: string) {
  return store().prepare(`SELECT id, json_extract(payload,'$.accountId') AS accountId,
    json_extract(payload,'$.skuId') AS skuId, substr(json_extract(payload,'$.messages[0].text'),1,120) AS brief,
    json_extract(payload,'$.format') AS format, json_extract(payload,'$.projectId') AS projectId,
    json_extract(payload,'$.updated') AS updated, json_extract(payload,'$.lastStep') AS step
    FROM creation_sessions WHERE (?='' OR json_extract(payload,'$.accountId')=?)
    ORDER BY updated DESC,rowid DESC`).all(accountId,accountId) as ConversationSummary[];
}
