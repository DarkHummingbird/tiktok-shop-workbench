import { deliveryKind, deliveryLabel } from "./delivery-label";
import { archiveIds } from "./archive";
import type { Format } from "./compiler";
import { listProductions, pendingScriptReview } from "./production-store";
import { store, workspace, type Job } from "./store";
import { videoTasks } from "./media-video-store";
import { timelineState } from "./timeline-store";

export type ProjectProgress = {
  id: string; title: string; format: Format; accountId: string; skuId: string; archived: boolean;
  status: "draft" | "review" | "approved" | "rejected";
  stage: "script" | "shots" | "timeline" | "studio" | "review";
  thumbnailId?: string;
  taskStatus?: "unknown" | "active";
  label: string; action: string; jobId?: string; shotId?: string;
};

export type OpenTask = ProjectProgress & { taskId: string };

export function recentProjectProgress(data = workspace(), pending?: OpenTask[]): ProjectProgress[] {
  const jobs = data.jobs;
  const productIds = new Set(data.assets.filter(asset => asset.role === "product").map(asset => asset.id));
  const archived = archiveIds("project");
  return listProductions().map(draft => {
    const base = { id: draft.id, thumbnailId: draft.refs.find(id => productIds.has(id)), title: draft.title, format: draft.format,
      accountId: draft.accountId, skuId: draft.skuId, archived: archived.has(draft.id), status: "draft" as const };
    const timeline = Object.values(timelineState(draft));
    const selected = timeline.map(slot => slot.selected);
    const mediaTasks = videoTasks(draft.id)
      .filter(task => ["unknown", "submitting", "queued", "running"].includes(task.status))
      .sort((a, b) => Number(b.status === "unknown") - Number(a.status === "unknown"));
    const needsReview = pendingScriptReview(draft.id, draft.revision);
    const script = { ...base, stage: "script" as const, label: "脚本评审待确认", action: "处理脚本评审" };
    const video = mediaTasks.map(task => {
      const index = draft.shots.findIndex(shot => shot.id === task.shotId);
      const label = task.status === "unknown" ? "视频提交结果未知，请先核对" : task.error ? "视频查询中断" : "镜头视频待查询";
      return { ...base, stage: "studio" as const, shotId: task.shotId, taskId: task.id,
        taskStatus: task.status === "unknown" ? "unknown" as const : "active" as const,
        label, shotLabel: index < 0 ? "历史镜头" : "镜头 " + (index + 1),
        action: task.status === "unknown" ? "核对原任务" : "查询原任务" };
    });
    if (pending) {
      pending.push(...video.map(row => ({ ...row, label: row.shotLabel + " · " + row.label })));
      if (!base.archived && needsReview) pending.push({ ...script, taskId: "script:" + draft.id });
    }
    if (video.length) return video[0];
    if (needsReview) return script;
    const sent = jobs.find(job => job.snapshot.production?.id === draft.id && job.snapshot.production.revision === draft.revision
      && (!job.snapshot.timelineCut || job.snapshot.timelineCut.clips.every((clip, index) => clip.id === selected[index])));
    if (sent?.status === "approved") return { ...base, stage: "review", status: sent.status, label: deliveryLabel(sent) + " · 已通过", action: deliveryKind(sent) === "来源待核对" ? "核对来源" : "查看交付文件", jobId: sent.id };
    if (sent?.status === "review") return { ...base, stage: "review", status: sent.status, label: deliveryLabel(sent) + " · 待审核", action: "去审片", jobId: sent.id };
    if (sent?.status === "rejected") return { ...base, stage: "review", status: sent.status, label: deliveryLabel(sent) + " · 已退回", action: "查看退回原因", jobId: sent.id };
    if (!draft.shots.length) return { ...base, stage: "script", label: "脚本草稿", action: "继续脚本" };
    if (new Set(draft.shots.map(shot => shot.beat)).size !== draft.script.length)
      return { ...base, stage: "shots", label: "有脚本段落缺少镜头", action: "补充分镜" };
    const stale = timeline.filter(slot => slot.needsReview).length;
    if (stale) return { ...base, stage: "timeline", label: `${stale} 镜需要核对`, action: "去核对镜头版本" };
    if (timeline.some(slot => slot.versions.length)) {
      const count = selected.filter(Boolean).length;
      return { ...base, stage: "timeline", label: count === draft.shots.length ? "镜头已选齐，待送审" : `剪辑中 · 已选 ${count}/${draft.shots.length} 镜`,
        action: count === draft.shots.length ? "去合成与送审" : "继续剪辑" };
    }
    if (draft.studio) return { ...base, stage: "studio", label: "镜头制作中", action: "继续制作" };
    return { ...base, stage: "shots", label: `分镜草稿 · ${draft.shots.length} 镜`, action: "继续分镜" };
  });
}

export function projectDashboard(items: ProjectProgress[], jobs: Job[], pending?: OpenTask[]) {
  const active = items.filter(item => !item.archived);
  // Keep unresolved generation visible even if its project has been archived.
  const tasks = (pending ?? active.filter(item => item.taskStatus).map(item => ({ ...item, taskId: item.id })))
    .sort((a, b) => Number(b.taskStatus === "unknown") - Number(a.taskStatus === "unknown"));
  const reviews = jobs.filter(job => !job.archived && (job.status === "review" ||
    (job.mode === "atlas" ? job.actual === null : ["queued", "working", "failed"].includes(job.status))))
    .sort((a, b) => Number(b.status === "uncertain") - Number(a.status === "uncertain"));
  return {
    recent: active.slice(0, 5), total: active.length, scopeTotal: items.length, tasks,
    pending: reviews.filter(job => job.status === "review").length,
    reviews: reviews.map(job => ({
      id: job.id, title: job.snapshot.production?.title ?? job.snapshot.dossier.name, account: job.snapshot.account.name,
      sku: job.snapshot.dossier.sku, revision: job.snapshot.production?.revision, status: job.status, label: deliveryLabel(job),
      action: job.status === "review" ? "审核这条成片" : job.mode === "atlas" ? "核对历史任务"
        : job.status === "failed" ? "查看合成失败原因" : "查看本地合成",
    })),
  };
}

// Progress is already in creation order. Filter before slicing, including archived rows.
export function projectPage(items: ProjectProgress[], query: URLSearchParams, accounts: { id: string; name: string }[]) {
  const title = query.get("title")?.trim().toLowerCase();
  const account = query.get("account");
  const sku = query.get("sku");
  const status = query.get("status");
  const archive = query.get("archive");
  const sort = query.get("sort");
  const names = new Map(accounts.map(item => [item.id, item.name]));
  const scoped = account ? items.filter(item => item.accountId === account) : items;
  const visible = scoped.filter(item =>
    (!title || item.title.toLowerCase().includes(title)) &&
    (!sku || item.skuId === sku) && (!status || item.status === status) &&
    (!archive || archive === "all" || item.archived === (archive === "archived")));
  if (sort === "title") visible.sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));
  if (sort === "account") visible.sort((a, b) => (names.get(a.accountId) ?? "").localeCompare(names.get(b.accountId) ?? "", "zh-CN"));
  if (sort === "status") visible.sort((a, b) => a.label.localeCompare(b.label, "zh-CN"));
  const limit = Math.max(1, Math.min(100, Number(query.get("limit")) || 100));
  const offset = Math.max(0, Number(query.get("offset")) || 0);
  return { items: visible.slice(offset, offset + limit), total: visible.length, scopeTotal: scoped.length, offset };
}

// Compare the current draft with the frozen cut without modifying the snapshot.
export function reviewContext(jobs: Job[]) {
  const db = store();
  const revisions = new Map((db.prepare("SELECT id,revision FROM productions").all() as { id: string; revision: number }[])
    .map(item => [item.id, item.revision]));
  const choices = new Map((db.prepare("SELECT draftId,shotId,versionId FROM timeline_selections").all() as
    { draftId: string; shotId: string; versionId: string }[]).map(item => [item.draftId + ":" + item.shotId, item.versionId]));
  const context: Record<string, { revision: number; changed: boolean; target?: string }> = {};
  const target = db.prepare(`SELECT t.shotId FROM job_review_history h LEFT JOIN review_targets t ON t.historyId=h.id
    WHERE h.jobId=? ORDER BY h.rowid DESC LIMIT 1`);
  for (const job of jobs) {
    const draft = job.snapshot.production;
    if (!draft) continue;
    const revision = revisions.get(draft.id);
    if (!revision) continue;
    const changed = job.snapshot.timelineCut?.clips.some(clip => choices.get(draft.id + ":" + clip.shotId) !== clip.id);
    const row = job.status === "rejected" ? target.get(job.id) as { shotId: string | null } | undefined : undefined;
    context[job.id] = { revision, changed: Boolean(changed), ...(row?.shotId && {target:row.shotId}) };
  }
  return context;
}
