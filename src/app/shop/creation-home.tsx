"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Clapperboard, Layers3, Mic, Play, Repeat2, Users } from "lucide-react";
import { ListFilters, type useListFilters } from "./list-filters";
import type { Account, Dossier, Format } from "@/lib/commerce/compiler";
import { formats } from "@/lib/commerce/compiler";
import type { ProjectProgress } from "@/lib/commerce/project-progress";
import styles from "./workbench.module.css";

export const recipes = {
  ugc: { name: "达人商品体验", purpose: "让观众看到商品怎么用。", input: "商品图、出镜人设、真实使用动作", result: "问题开场 → 实物示范 → 购买引导", icon: Mic },
  remake: { name: "参考广告改编", purpose: "用自己的商品和台词重做一条参考广告。", input: "商品图、参考视频、改编方向", result: "拆解节奏 → 替换脚本和镜头 → 原创出片", icon: Repeat2 },
  drama: { name: "剧情带货短片", purpose: "用角色冲突带出商品的用途。", input: "商品图、角色目标、阻碍、场景", result: "冲突开场 → 冲突升级 → 商品解法 → 收束", icon: Clapperboard },
  skit: { name: "双人趣味广告", purpose: "用两个人的对话和反转介绍商品。", input: "商品图、角色 A/B、铺垫和笑点", result: "双人铺垫 → 对话反转 → 商品揭晓", icon: Users },
} as const;

export function VideoStartOptions({ start, assistant, selection, back }: {
  start: (format: Format) => void; assistant: () => void; selection?: string; back?: () => void;
}) {
  return <section className={styles.panel}>
    <div className={styles.jobHeader}>
      <div><h2>新建视频</h2><p>{selection || "已有方向可以直接选玩法，想一起策划可以先和创作助手对话。"}</p></div>
      <div className={styles.toolbar}>
        {back && <button type="button" onClick={back}>返回调整参考图</button>}
        <button className={styles.primary} onClick={assistant}>与创作助手对话 <ArrowRight size={15} /></button>
      </div>
    </div>
    <div className={styles.recipeGrid}>{(Object.keys(recipes) as Format[]).map(key => {
      const recipe = recipes[key];
      return <article key={key} className={styles.recipe}>
        <recipe.icon size={22} aria-hidden="true" />
        <h3>{recipe.name}</h3>
        <p>{recipe.purpose}</p>
        <dl><dt>要准备</dt><dd>{recipe.input}</dd><dt>制作顺序</dt><dd>{recipe.result}</dd></dl>
        <button className={styles.primary} type="button" onClick={() => start(key)}>开始{recipe.name}<ArrowRight size={15} /></button>
      </article>;
    })}</div>
  </section>;
}

export function CreationHome({ request, create, open, review, pending, accounts, dossiers, filters }: {
  accounts: Account[]; dossiers: Dossier[]; filters: ReturnType<typeof useListFilters>;
  request: <T>(body?: object | FormData, query?: string) => Promise<T>;
  create: () => void; open: (project: ProjectProgress) => void; review: () => void; pending: number;
}) {
  const [recent, setRecent] = useState<ProjectProgress[]>();
  const [total, setTotal] = useState(0);
  const [archiving, setArchiving] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const filterActive = Boolean(filters.query.trim() || filters.account || filters.sku || filters.status || filters.archive !== "active");
  const filterKey = [filters.query, filters.account, filters.sku, filters.status, filters.archive].join("|");
  useEffect(() => {
    let active = true;
    const query = filterActive ? "?projectProgress=1" : "?projectProgress=1&meta=1&limit=100";
    request<ProjectProgress[] | { items: ProjectProgress[]; total: number }>(undefined, query).then(value => {
      if (!active) return;
      const items = Array.isArray(value) ? value : value.items;
      setRecent(items);
      setTotal(Array.isArray(value) ? value.length : value.total);
    }, () => { if (active) setError("暂时无法读取项目，可以继续新建。"); });
    return () => { active = false; };
  }, [request, filterKey, filterActive]);
  async function loadMore() {
    if (!recent || filterActive) return;
    setLoadingMore(true);
    try {
      const value = await request<{ items: ProjectProgress[]; total: number }>(undefined, `?projectProgress=1&meta=1&limit=100&offset=${recent.length}`);
      setRecent(current => [...(current ?? []), ...value.items]);
      setTotal(value.total);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "加载更多项目失败");
    } finally {
      setLoadingMore(false);
    }
  }
  async function archive(project: ProjectProgress) {
    setArchiving(true);
    setError("");
    try {
      await request({ action: "set-archive", kind: "project", id: project.id, archived: !project.archived });
      setRecent(items => items?.map(item => item.id === project.id ? { ...item, archived: !item.archived } : item));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "归档失败");
    } finally {
      setArchiving(false);
    }
  }
  const visible = recent?.filter(filters.matches);
  return <div className={styles.grid}>
    <section className={styles.panel}>
      <div className={styles.jobHeader}>
        <div><h2>视频项目</h2><p>查找并续做项目，或从商品开始做一条新视频。</p></div>
        <button className={styles.primary} onClick={create}>新建视频 <ArrowRight size={15} /></button>
      </div>
      {error && <p role="status">{error}</p>}
      <ListFilters filters={filters} accounts={accounts} dossiers={dossiers} statuses={{ draft: "制作中", review: "待审核", approved: "已通过", rejected: "已退回" }} />
      {visible?.length === 0 && <p>没有符合筛选条件的项目。</p>}
      {visible?.map(project => <div key={project.id} className={styles.recentRow}>
        <div><strong>{project.title}</strong><p>{accounts.find(item => item.id === project.accountId)?.name} · {dossiers.find(item => item.id === project.skuId)?.sku} · {formats[project.format].label} · {project.label}</p></div>
        <div className={styles.toolbar}><button type="button" aria-label={`${project.action} ${project.title}`} onClick={() => open(project)}><Play size={15} /> {project.action}</button><button type="button" disabled={archiving} onClick={() => void archive(project)}>{project.archived ? "取消归档" : "归档项目"}</button></div>
      </div>)}
      {recent && <div className={styles.toolbar}><span>已加载 {recent.length} / {total} 个项目</span>
        {!filterActive && recent.length < total && <button type="button" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? "正在加载…" : "加载更多项目"}</button>}
      </div>}
    </section>
    <section className={styles.panel}>
      <h2>审片与交付</h2>
      <p>{pending ? `有 ${pending} 条成片待审核。` : "送审后的成片会出现在这里。"}</p>
      <button type="button" onClick={review}><Layers3 size={16} /> 查看成片</button>
    </section>
  </div>;
}
