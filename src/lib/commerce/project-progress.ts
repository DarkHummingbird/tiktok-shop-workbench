import { archiveIds } from "./archive";
import type { Format } from "./compiler";
import { listProductions } from "./production-store";
import { store, workspace } from "./store";
import { timelineState } from "./timeline-store";

export type ProjectProgress = {
  id: string; title: string; format: Format; accountId: string; skuId: string; archived: boolean;
  status: "draft" | "review" | "approved" | "rejected";
  stage: "script" | "shots" | "timeline" | "studio" | "review";
  label: string; action: string; jobId?: string; shotId?: string;
};

export function recentProjectProgress(): ProjectProgress[] {
  const db = store();
  const jobs = workspace().jobs;
  const archived = archiveIds("project");
  return listProductions().map(draft => {
    const base = { id: draft.id, title: draft.title, format: draft.format,
      accountId: draft.accountId, skuId: draft.skuId, archived: archived.has(draft.id), status: "draft" as const };
    const timeline = Object.values(timelineState(draft));
    const selected = timeline.map(slot => slot.selected);
    const mediaTask = (db.prepare("SELECT payload FROM media_video_tasks WHERE draftId=? ORDER BY rowid DESC").all(draft.id) as { payload: string }[])
      .map(row => JSON.parse(row.payload) as { shotId: string; revision: number; status: string })
      .filter(task => task.revision === draft.revision && ["unknown", "submitting", "queued", "running"].includes(task.status))
      .sort((a, b) => Number(b.status === "unknown") - Number(a.status === "unknown"))[0];
    if (mediaTask) return { ...base, stage: "studio", shotId: mediaTask.shotId,
      label: mediaTask.status === "unknown" ? "视频提交结果未知，请先核对" : "镜头视频待查询",
      action: mediaTask.status === "unknown" ? "核对原任务" : "查询原任务" };
    const sent = jobs.find(job => job.snapshot.production?.id === draft.id && job.snapshot.production.revision === draft.revision
      && (!job.snapshot.timelineCut || job.snapshot.timelineCut.clips.every((clip, index) => clip.id === selected[index])));
    if (sent?.status === "approved") return { ...base, stage: "review", status: sent.status, label: "审核通过", action: "下载成片", jobId: sent.id };
    if (sent?.status === "review") return { ...base, stage: "review", status: sent.status, label: "成片待审核", action: "去审片", jobId: sent.id };
    if (sent?.status === "rejected") return { ...base, stage: "review", status: sent.status, label: "成片已退回", action: "查看退回原因", jobId: sent.id };
    const pending = db.prepare(`SELECT 1 FROM script_reviews WHERE projectId=? AND revision=?
      AND json_extract(payload, '$.decidedAt') IS NULL`).get(draft.id, draft.revision);
    if (pending) return { ...base, stage: "script", label: "脚本评审待确认", action: "处理脚本评审" };
    if (!draft.shots.length) return { ...base, stage: "script", label: "脚本草稿", action: "继续脚本" };
    const stale = timeline.filter(slot => slot.needsReview).length;
    if (stale) return { ...base, stage: "timeline", label: `${stale} 镜需要核对`, action: "去核对镜头版本" };
    if (timeline.some(slot => slot.versions.length)) {
      const count = selected.filter(Boolean).length;
      return { ...base, stage: "timeline", label: count === draft.shots.length ? "镜头已选齐，待送审" : `剪辑中 · 已选 ${count}/${draft.shots.length} 镜`,
        action: count === draft.shots.length ? "去合成与送审" : "继续剪辑" };
    }
    if (draft.studio) return { ...base, stage: "studio", label: "模拟镜头制作中", action: "继续制作" };
    return { ...base, stage: "shots", label: `分镜草稿 · ${draft.shots.length} 镜`, action: "继续分镜" };
  });
}
