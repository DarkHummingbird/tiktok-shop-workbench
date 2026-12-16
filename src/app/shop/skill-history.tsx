"use client";

import { useEffect, useState } from "react";
import type { SkillRun } from "@/lib/commerce/skill-history";
import styles from "./workbench.module.css";

const labels: Record<string, string> = {
  "director.script": "模型写脚本", "director.board": "模型排分镜",
  "story.rewrite": "模型画面返工", "story.repair": "剧情核对和文字返工",
  "brief.preferences": "核对创作偏好", "brief.amend": "修订资料和素材", "brief.route": "判断玩法", "brief.clarify": "补齐创作资料", "creative.concepts": "创意提案",
  "vision.inspect": "视觉质检（模拟）", "vision.repair": "逐镜返工（模拟）",
  "shot.clarify": "追问镜头调整方向", "shot.revise": "生成或确认逐镜修改",
};

export function SkillHistory({ scope, request, refresh }: {
  scope: string; request: <T>(body?: object, query?: string) => Promise<T>; refresh: number;
}) {
  const [open, setOpen] = useState(false);
  const [runs, setRuns] = useState<SkillRun[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    request<SkillRun[]>(undefined, `?skillRuns=${scope}`).then(
      data => { if (active) { setRuns(data); setError(""); } },
      failure => { if (active) setError(failure.message); },
    );
    return () => { active = false; };
  }, [scope, request, refresh, open]);

  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>创作记录</summary>
    {error && <p role="alert">{error}</p>}
    {!error && !runs && <p>正在读取记录…</p>}
    {runs?.length === 0 && <p>当前还没有 Skill 执行记录。</p>}
    {runs && runs.length > 0 && <ol className={styles.reviewShots}>{runs.map(run => <li key={run.id}>
      <strong>{labels[run.skill] ?? run.skill} · {run.status}</strong>
      <p>{run.detail}</p><small>v{run.version} · {new Date(run.created).toLocaleString("zh-CN")}</small>
    </li>)}</ol>}
  </details>;
}
