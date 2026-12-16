"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, Check, ChevronRight, Inbox, Clapperboard, Layers3, Mic, Play, Repeat2, Users } from "lucide-react";
import type { firstVideoStep } from "./shop-navigation";
import { ListFilters, type useListFilters } from "./list-filters";
import { formats, type Account, type Asset, type Dossier, type Format } from "@/lib/commerce/compiler";
import type { ProjectProgress, projectDashboard, projectPage } from "@/lib/commerce/project-progress";
import styles from "./workbench.module.css";

export const recipes = {
  ugc: { name: formats.ugc.label, purpose: "让观众看到商品怎么用。", input: "商品图、出镜人设、真实使用动作", result: "问题开场 → 实物示范 → 购买引导", icon: Mic },
  remake: { name: formats.remake.label, purpose: "用自己的商品和台词重做一条参考广告。", input: "商品图、参考视频、改编方向", result: "拆解节奏 → 替换脚本和镜头 → 原创出片", icon: Repeat2 },
  drama: { name: formats.drama.label, purpose: "用角色冲突带出商品的用途。", input: "商品图、角色目标、阻碍、场景", result: "冲突开场 → 冲突升级 → 商品解法 → 收束", icon: Clapperboard },
  skit: { name: formats.skit.label, purpose: "用两个人的对话和反转介绍商品。", input: "商品图、角色 A/B、铺垫和笑点", result: "双人铺垫 → 对话反转 → 商品揭晓", icon: Users },
} as const;

export function VideoStartOptions({ start, assistant, selection, back, images, hasPacing }: {
  images: Asset[]; hasPacing?: boolean;
  start: (format: Format) => void; assistant: () => void; selection?: string; back?: () => void;
}) {
  return <section className={styles.panel}>
    <div className={styles.jobHeader}>
      <div><h2>选择创作方式</h2><p>{selection && <strong>{selection} · </strong>}第一次试做，告诉助手想拍什么。已有脚本方向，可直接选下方玩法。</p></div>
      <div className={styles.toolbar}>
        {back && <button type="button" onClick={back}>返回调整参考图</button>}
        <button className={styles.primary} onClick={assistant}>与创作助手对话 <ArrowRight size={15} /></button>
      </div>
    </div>
    {images.length > 0 && <div className={styles.seedImages}>
      {images.map(asset => <figure key={asset.id}>
        <Image unoptimized width={54} height={54} alt={asset.name} src={`/api/shop?asset=${asset.id}`} />
        <figcaption>{asset.role === "scene" ? "场景参考图" : "商品图"}</figcaption>
      </figure>)}
    </div>}
    <div className={styles.recipeGrid}>{(Object.keys(recipes) as Format[]).map(key => {
      const recipe = recipes[key];
      return <article key={key} className={styles.recipe}>
        <recipe.icon size={22} aria-hidden="true" />
        <h3>{recipe.name}</h3>
        <p>{recipe.purpose}</p>
        <dl><dt>要准备</dt><dd>{recipe.input}</dd><dt>制作顺序</dt><dd>{recipe.result}</dd></dl>
        {key === "remake" && <p className={styles.recipeNote}>{hasPacing ? "下一步可选素材库中的参考片" : "下一步可上传 15 秒以内的参考片"}</p>}
        <button className={styles.primary} type="button" onClick={() => start(key)}>开始{recipe.name}<ArrowRight size={15} /></button>
      </article>;
    })}</div>
  </section>;
}

type CreationEntry = { nextStep: ReturnType<typeof firstVideoStep>; begin: () => void };
const stepCopy = {
  account: { title: "设置视频账号", hint: "填写本地账号资料，无需登录 TikTok。", action: "去账号设置" },
  product: { title: "添加商品", hint: "写商品名，核对品类，再选一个看得见的特点。", action: "去添加商品" },
  video: { title: "创建视频项目", hint: "选择玩法或与创作助手对话，保存第一份脚本。", action: "开始创作" },
} as const;

function FirstVideoGuide({ nextStep, begin }: CreationEntry) {
  const steps = ["account", "product", "video"] as const;
  const current = steps.indexOf(nextStep);
  return <>
    <div className={styles.jobHeader}>
      <h2>制作第一条视频</h2>
      <span className={styles.badge}>第 {current + 1} 步，共 3 步</span>
    </div>
    <ol className={styles.firstVideoSteps}>
      {steps.map((step, index) => <li key={step} aria-current={step === nextStep ? "step" : undefined}>
        <span>{index < current ? <Check size={16} aria-label="已完成" /> : index + 1}</span>
        <div><strong>{stepCopy[step].title}</strong>
          <p>{index < current ? (index === 0 ? "账号已就绪" : "已有匹配账号品类的商品") : stepCopy[step].hint}</p>
        </div>
        {step === nextStep && <button type="button" className={styles.primary} onClick={begin}>
          {stepCopy[step].action}<ArrowRight size={15} /></button>}
      </li>)}
    </ol>
  </>;
}

type ProjectProps = CreationEntry & {
  accounts: Account[]; dossiers: Dossier[];
  request: <T>(body?: object | FormData, query?: string) => Promise<T>;
  open: (project: ProjectProgress) => void;
};

function ProjectName({ project, accounts, dossiers }: Pick<ProjectProps, "accounts" | "dossiers"> & { project: ProjectProgress }) {
  const sku = dossiers.find(item => item.id === project.skuId);
  return <div className={styles.projectIdentity}>
    {project.thumbnailId && <Image className={styles.projectThumbnail} unoptimized width={50} height={64} alt=""
      src={`/api/shop?asset=${project.thumbnailId}`} />}
    <div className={styles.projectName}>
    <strong>{project.title}</strong>
    <p>{accounts.find(item => item.id === project.accountId)?.name ?? "账号待核对"} · {sku?.name}（{sku?.sku}）</p>
    <small>{recipes[project.format].name} · {project.label}</small>
    </div>
  </div>;
}

export function CreationHome({ scope, request, tasksOnly, allTasks, open, review, projects, accounts, dossiers, nextStep, begin }: ProjectProps & {
  tasksOnly: boolean; allTasks: () => void; scope: string; review: (id?: string) => void; projects: (archived: boolean) => void;
}) {
  const [version, refresh] = useState(0);
  const [data, setData] = useState<ReturnType<typeof projectDashboard>>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        if (document.visibilityState === "visible" || !tasksOnly) {
          const next = await request<ReturnType<typeof projectDashboard>>(undefined,
            "?projectProgress=1&dashboard=1&account=" + encodeURIComponent(scope));
          if (active) { setData(next); setError(""); }
        }
      } catch (error) {
        if (active) setError(error instanceof Error ? error.message : "读取任务失败");
      } finally {
        if (active && tasksOnly) timer = setTimeout(load, 15000);
      }
    };
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [request, scope, tasksOnly, version]);
  const total = (data?.reviews.length ?? 0) + (data?.tasks.length ?? 0);
  return <div className={tasksOnly ? styles.stack : styles.homeGrid}>
    {!tasksOnly &&
    <section className={styles.panel}>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!data && !error && <p role="status">正在读取项目…</p>}
      {data && (data.scopeTotal === 0 ? <FirstVideoGuide nextStep={nextStep} begin={begin} /> : <>
        <div className={styles.jobHeader}>
          <div><h2>最近创建</h2><p>继续上次的工作，或从商品新建视频。</p></div>
        </div>
        {data.recent.map(project => <div className={styles.recentRow} key={project.id}>
          <ProjectName {...{ project, accounts, dossiers }} />
          <button type="button" aria-label={`${project.action} ${project.title}`} onClick={() => open(project)}>{project.action}<ChevronRight size={15}/></button>
        </div>)}
        {!data.total && <p className={styles.callout}>当前范围内的项目均已归档。</p>}
        <button type="button" className={styles.textLink} onClick={() => projects(!data.total)}>
          {data.total ? "查看全部项目" : "查看已归档项目"}（{data.total || data.scopeTotal}）<ArrowRight size={15}/>
        </button>
      </>)}
    </section>}
    {!tasksOnly && data?.scopeTotal === 0 && total === 0 && !data.pending ?
    <section className={styles.panel}>
      <h2>第一次试做</h2>
      <div className={styles.todo}><strong>准备一张商品原图</strong>
        <p>保存商品后上传图片，点「用这张图做视频」，再告诉创作助手想拍什么。</p></div>
      <div className={styles.todo}><strong>从脚本到样片</strong>
        <p>确认脚本后生成分镜，在镜头制作里补齐模拟预览。到剪辑页选用镜头，合成后送审。</p></div>
      <p className={styles.callout}>模拟试做免费，无需 API 密钥。审核通过后可下载样片和字幕，不会自动发布。</p>
    </section> :
    <section className={styles.panel}>
      <div className={styles.jobHeader}><h2>待处理{data ? " · " + total : ""}</h2>{data && <span className={styles.badge}>{data.pending} 条待审核</span>}</div>
      {tasksOnly && <>
        <div className={styles.jobHeader}><p>每 15 秒更新本机记录。提交结果未知时请核对原任务，避免重复生成。</p>
          <button onClick={() => refresh(n => n + 1)}>刷新任务</button>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {!data && !error && <p role="status">正在读取任务…</p>}
      </>}
      {data?.tasks.slice(0, tasksOnly ? undefined : 3).map(task => <div className={styles.todo} key={task.taskId}>
        {task.archived && <span className={styles.badge}>已归档项目</span>}
        <ProjectName project={task} accounts={accounts} dossiers={dossiers} />
        <button type="button" className={styles.textLink} onClick={() => open(task)}>
          <AlertCircle size={15} />{task.action}
        </button>
      </div>)}
      {data?.reviews.slice(0, tasksOnly ? undefined : 3).map(reviewItem => <div className={styles.todo} key={reviewItem.id}>
        <strong>{reviewItem.title}</strong>
        <p>{reviewItem.account} · {reviewItem.sku} · {reviewItem.label}</p>
        <button type="button" className={styles.textLink} onClick={() => review(reviewItem.id)}>
          {reviewItem.action}<ChevronRight size={15}/>
        </button>
      </div>)}
      {data && !data.tasks.length && !data.reviews.length && <div className={styles.todo}><Inbox size={22}/> 当前账号范围没有待处理任务</div>}
      <div className={styles.actions}>
        {!tasksOnly && <button type="button" onClick={allTasks}>全部任务</button>}
        <button type="button" onClick={() => review()}><Layers3 size={16} /> 查看成片</button>
      </div>
    </section>}
  </div>;
}

export type ProjectPosition = { key: string; pages: number; anchor?: string };

export function ProjectList({ request, open, accounts, dossiers, filters, position, nextStep, begin }: ProjectProps & {
  filters: ReturnType<typeof useListFilters>; position: { current: ProjectPosition };
}) {
  const [result, setResult] = useState<ReturnType<typeof projectPage>>();
  const [archiving, setArchiving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, refresh] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const list = useRef<HTMLElement>(null);
  const key = new URLSearchParams({ title: filters.query.trim(), account: filters.account, sku: filters.sku,
    status: filters.status, archive: filters.archive, sort: filters.sort }).toString();
  const url = "?projectProgress=1&meta=1&limit=100&" + key;
  useEffect(() => {
    let active = true;
    const previous = position.current;
    const pages = previous.key === key ? previous.pages : 1;
    setLoading(true);
    setError("");
    setSelectedIds([]);
    setResult(undefined);
    const timer = window.setTimeout(async () => {
      try {
        const first = await request<ReturnType<typeof projectPage>>(undefined, url);
        for (let i = 1; active && i < pages && first.items.length < first.total; i++) {
          const next = await request<ReturnType<typeof projectPage>>(undefined, url + "&offset=" + i * 100);
          first.items.push(...next.items);
        }
        if (!active) return;
        position.current = { key, pages: Math.max(1, Math.ceil(first.items.length / 100)) };
        setResult(first);
        if (previous.key === key && previous.anchor) requestAnimationFrame(() => {
          list.current?.querySelector(`[data-project="${CSS.escape(previous.anchor!)}"]`)?.scrollIntoView({ block: "center" });
        });
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : "读取项目失败");
      } finally { if (active) setLoading(false); }
    }, filters.query ? 180 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [request, key, url, reload, filters.query, position]);

  async function loadMore() {
    if (!result) return;
    setLoading(true);
    setError("");
    try {
      const page = await request<ReturnType<typeof projectPage>>(undefined, url + "&offset=" + result.items.length);
      if (position.current.key !== key) return;
      position.current.pages++;
      setResult({ ...page, items: [...result.items, ...page.items] });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "加载更多项目失败");
    } finally { setLoading(false); }
  }

  async function archive(ids: string[], archived: boolean) {
    setArchiving(true);
    let count = 0;
    try {
      for (const id of ids) {
        await request({ action: "set-archive", kind: "project", id, archived });
        count++;
      }
    } catch (failure) {
      setError(`完成 ${count}/${ids.length} 项。${failure instanceof Error ? failure.message : "归档失败"}`);
      return;
    } finally { setArchiving(false); }
    refresh(value => value + 1);
  }

  const narrowed = Boolean(filters.query.trim() || filters.sku || filters.status || filters.archive !== "active");
  return <section className={styles.panel} ref={list}>
    <div className={styles.jobHeader}>
      <div><h2>项目列表</h2><p>查找已保存的视频项目，继续编辑、审片或下载。</p></div>
    </div>
    <fieldset disabled={archiving || (loading && !!result)}>
      <ListFilters compact filters={filters} accounts={accounts} dossiers={dossiers} statuses={{ draft: "制作中", review: "待审核", approved: "已通过", rejected: "已退回" }} />
    </fieldset>
    {error && <p role="alert" className={styles.error}>{error} <button onClick={() => refresh(value => value + 1)}>重新加载</button></p>}
    {selectedIds.length > 0 && <button type="button" disabled={archiving || loading} onClick={() => void archive(selectedIds, true)}>归档所选 {selectedIds.length} 项</button>}
    {result && !result.total && <div className={styles.emptyProjects}>
      <Clapperboard size={30} aria-hidden />
      {narrowed ? <>
        <h3>没有符合筛选条件的项目</h3>
        <p>试试其他标题，或清空筛选条件。</p>
      </> : result.scopeTotal ? <>
        <h3>当前范围内的项目均已归档</h3>
        <button type="button" onClick={() => filters.archiveSet("archived")}>查看已归档项目（{result.scopeTotal}）</button>
      </> : <>
        <h3>{filters.account ? "当前账号还没有视频项目" : "还没有视频项目"}</h3>
        <p>{nextStep === "account" ? "先设置视频账号。" : nextStep === "product" ? "先添加与账号品类匹配的商品。" : ""}保存脚本后，项目会出现在这里。</p>
        <button type="button" className={styles.primary} onClick={begin}>
          {nextStep === "video" ? "创建第一个视频" : stepCopy[nextStep].action}<ArrowRight size={15} />
        </button>
      </>}
    </div>}
    {result?.items.map(project => <div key={project.id} data-project={project.id} className={styles.recentRow}>
      {!project.archived && <input type="checkbox" aria-label={`选择项目 ${project.title}`} disabled={archiving} checked={selectedIds.includes(project.id)}
        onChange={event => setSelectedIds(ids => event.target.checked ? [...ids, project.id] : ids.filter(id => id !== project.id))} />}
      <ProjectName {...{ project, accounts, dossiers }} />
      <div className={styles.actions}><button type="button" aria-label={`${project.action} ${project.title}`} onClick={() => {
        position.current.anchor = project.id;
        open(project);
      }}><Play size={15} /> {project.action}</button>
      <button type="button" disabled={archiving || loading} onClick={() => void archive([project.id], !project.archived)}>{project.archived ? "取消归档" : "归档项目"}</button></div>
    </div>)}
    {loading && <p role="status">正在读取项目…</p>}
    {result && result.total > 0 && <div className={styles.toolbar}><span>已加载 {result.items.length} / {result.total} 个项目</span>
      {result.items.length < result.total && <button type="button" disabled={loading || archiving} onClick={() => void loadMore()}>加载更多项目</button>}
    </div>}
  </section>;
}
