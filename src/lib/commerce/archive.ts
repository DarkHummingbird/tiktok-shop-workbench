import { store } from "./store";

const tables = { project: "productions", job: "jobs" } as const;
export type ArchiveKind = keyof typeof tables;

export function archiveIds(kind: ArchiveKind) {
  return new Set((store().prepare("SELECT id FROM shop_archives WHERE kind=?").all(kind) as {id: string}[]).map(row => row.id));
}

export function setArchived(kind: ArchiveKind, id: string, archived: boolean) {
  const db = store();
  if (!db.prepare(`SELECT 1 FROM ${tables[kind]} WHERE id=?`).get(id)) throw new Error("要归档的记录不存在");
  if (archived) db.prepare("INSERT OR IGNORE INTO shop_archives(kind,id) VALUES(?,?)").run(kind, id);
  else db.prepare("DELETE FROM shop_archives WHERE kind=? AND id=?").run(kind, id);
}
