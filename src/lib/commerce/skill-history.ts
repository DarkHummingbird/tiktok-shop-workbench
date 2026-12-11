import { store } from "./store";

export type SkillRun = {
  id: number; shot: string | null; skill: string; version: number;
  status: "成功" | "需补充" | "失败" | "已确认"; detail: string; created: number;
};

export function recordSkill(scope: string, skill: { id: string; version: number }, status: SkillRun["status"], detail: string, shot?: string) {
  store().prepare("INSERT INTO creation_skill_runs (scope,shot,skill,version,status,detail,created) VALUES (?,?,?,?,?,?,?)")
    .run(scope, shot ?? null, skill.id, skill.version, status, detail.slice(0, 400), Date.now());
}

export function skillHistory(scope: string) {
  return store().prepare("SELECT id,shot,skill,version,status,detail,created FROM creation_skill_runs WHERE scope=? ORDER BY id DESC LIMIT 100")
    .all(scope) as SkillRun[];
}
