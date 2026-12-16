import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { getDataDir } from "@/lib/paths";

export type LegacyScript = { id: string; project: string; title: string | null; version: number; selected: number };

// The legacy getDb() performs migrations and crash recovery. Never run those when
// looking up copy for Shop. Only fetch shot text for the chosen script.
export function readLegacyScripts(id: string | null) {
  const file = join(getDataDir(), "sqlite.db");
  if (!existsSync(file)) {
    if (id) throw new Error("找不到旧脚本，请重新查看列表");
    return [];
  }
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    if (!id) return db.prepare(`SELECT s.id, p.name AS project, s.title, s.version, s.selected
      FROM scripts s JOIN projects p ON p.id=s.project_id ORDER BY s.created_at DESC, s.id`).all() as LegacyScript[];
    const row = db.prepare("SELECT shots FROM scripts WHERE id=?").get(id) as { shots: string | null } | undefined;
    if (!row?.shots) throw new Error();
    const shots: unknown = JSON.parse(row.shots);
    if (!Array.isArray(shots)) throw new Error();
    const lines: string[] = [];
    for (const shot of shots) {
      if (typeof shot?.voiceover === "string" && shot.voiceover.trim()) lines.push(shot.voiceover.trim());
    }
    return { text: lines.join("\n"), skipped: shots.length - lines.length };
  } catch {
    throw new Error("无法读取旧脚本，请检查原项目或直接粘贴台词。");
  } finally {
    db.close();
  }
}
