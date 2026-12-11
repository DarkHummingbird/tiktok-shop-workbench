"use client";

import { CreationAssistant } from "./creation-assistant";

import { cloneElement, useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Archive, ArrowDownToLine, Clapperboard, Film, ImageIcon, Layers3, Package, Plus } from "lucide-react";
import { recoveryDelayMs, categories, formats, isClipAsset, roles, type Asset, type Category, type Dossier, type Format } from "@/lib/commerce/compiler";
import type { Job, Snapshot, workspace } from "@/lib/commerce/store";
import { playbooks, shotLines } from "@/lib/commerce/storyboard";
import { timelineSources } from "@/lib/commerce/timeline";
import { studioShot } from "@/lib/commerce/studio";
import { reviewChecklist, reviewFindings } from "@/lib/commerce/review";
import { assetTags } from "@/lib/commerce/planning";
import type { checkDelivery } from "@/lib/commerce/delivery-check";
import type { ProjectProgress } from "@/lib/commerce/project-progress";
import type { VideoImageSeed } from "@/lib/commerce/product-images";
import { cny, costSources } from "@/lib/commerce/cost-estimate";
import { AIConnectionsPanel } from "./ai-connections-panel";
import { BackupPanel } from "./backup-panel";
import { ListFilters, useListFilters } from "./list-filters";
import { CreationHome, VideoStartOptions } from "./creation-home";
import { CreativePlanner } from "./creative-planner";
import { FidelityReview, ProductImageReview } from "./visual-review";
import { OperationsPanel } from "./operations-panel";
import { ProductImageStudio } from "./product-image-studio";
import { ProductionEditor } from "./production-editor";
import styles from "./workbench.module.css";
import { clearRecovery, newProjectRecoveryKey } from "./recovery";

type Data = ReturnType<typeof workspace> & { jobTotal?: number };
const api = "/api/shop";
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const fields = (event: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(event.currentTarget));

async function request<T>(body?: object | FormData, query = ""): Promise<T> {
  const response = await fetch(api + (query || (body ? "" : "?jobLimit=100")), body instanceof FormData ? { method: "POST", body } : body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  } : { cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "工作台连接失败");
  return result as T;
}

function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <div className={styles.field}><label htmlFor={id}>{label}</label>{cloneElement(children, { id })}</div>;
}

function CategorySelect({ id, value, onChange }: { id?: string; value: Category; onChange: (value: Category) => void }) {
  return <select id={id} name="category" value={value} onChange={event => onChange(event.target.value as Category)}>
    {Object.entries(categories).map(([key, category]) => <option key={key} value={key}>{category.label}</option>)}
  </select>;
}

function AccountForm({ account, presenters, save, busy }: { account: Data["accounts"][number] | undefined; presenters: Data["assets"]; save: (body: object) => void; busy: boolean }) {
  const [category, setCategory] = useState<Category>(account?.category ?? "clothing");
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    const values = fields(event);
    save({ action: "account", ...values, id: account?.id, seconds: Number(values.seconds), jobCap: Math.round(Number(values.jobCap) * 100), cap: Math.round(Number(values.cap) * 100) });
  }}>
    <Field label="账号名称"><input name="name" required maxLength={100} placeholder="填写实际账号名称或 @用户名" defaultValue={account?.needsName ? "" : account?.name} /></Field>
    <Field label="品类">{account ? <input readOnly value={categories[category].label} /> : <CategorySelect value={category} onChange={setCategory} />}</Field>
    <Field label="市场"><input name="market" required maxLength={60} defaultValue={account?.market ?? "US"} /></Field>
    <Field label="口播语言"><input name="language" required maxLength={60} defaultValue={account?.language ?? "English"} /></Field>
    <Field label="口播语气"><input name="voice" required maxLength={200} defaultValue={account?.voice ?? "Warm and practical"} /></Field>
    <details className={styles.accountOptions}><summary>更多账号设置（可稍后填写）</summary><div className={styles.form}>
    <Field label="累计预算（USD）"><input name="cap" required type="number" min="0" max="100000" step="0.01" defaultValue={(account?.cap ?? 0) / 100} /></Field>
    <Field label="账号定位"><input name="positioning" maxLength={250} defaultValue={account?.profile?.positioning} /></Field>
    <Field label="常用达人／人设"><input name="presenter" maxLength={250} defaultValue={account?.profile?.presenter} /></Field>
    <Field label="常用达人参考图"><select name="presenterAssetId" defaultValue={account?.profile?.presenterAssetId ?? ""}>
      <option value="">未绑定</option>{presenters.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></Field>
    <Field label="单条预估上限（USD，0 表示只用累计预算）"><input name="jobCap" required type="number" min="0" max="100000" step="0.01"
      defaultValue={(account?.profile?.jobCap ?? 0) / 100} /></Field>
    <Field label="画面风格"><input name="style" maxLength={250} defaultValue={account?.profile?.style} /></Field>
    <Field label="默认内容策略"><input name="strategy" maxLength={250} defaultValue={account?.profile?.strategy} /></Field>
    <Field label="默认成片秒数"><input name="seconds" required type="number" min={3} max={90} defaultValue={account?.profile?.seconds ?? 15} /></Field>
    </div></details>
    {account && <input type="hidden" name="category" value={category} />}
    <button className={styles.primary} disabled={busy}>保存账号</button>
  </form>;
}

function DossierForm({ dossier, assets, save, busy }: { dossier?: Dossier; assets: Data["assets"]; save: (body: object) => void; busy: boolean }) {
  const [category, setCategory] = useState<Category>(dossier?.category ?? "clothing");
  const formId = useId();
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState("");
  return <form id={formId} className={styles.form} onSubmit={event => {
    event.preventDefault();
    save({ action: "dossier", ...fields(event), id: dossier?.id });
  }}>
    <details><summary>从商品资料填入待核对字段</summary>
      <Field label="公开商品链接"><input name="listingUrl" type="text" inputMode="url" placeholder="https://…" /></Field>
      <button type="button" disabled={busy || importing} onClick={async event => {
        const form = event.currentTarget.form;
        const link = form?.elements.namedItem("listingUrl") as HTMLInputElement | null;
        if (!form || !link || !/^https?:\/\//i.test(link.value)) { setImportNote("请输入公开的 HTTP 或 HTTPS 商品链接"); return; }
        setImporting(true);
        setImportNote("");
        try {
          const response = await fetch("/api/ingest/product", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: link.value, createProject: false }),
          });
          const result = await response.json() as { error?: string; product?: { title: string; description?: string; sourceUrl: string } };
          if (!response.ok || !result.product) throw new Error(result.error ?? "商品页未返回可用资料");
          const entries = { name: result.product.title, facts: result.product.description ?? "", evidence: result.product.sourceUrl };
          for (const [name, value] of Object.entries(entries)) {
            const input = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
            if (input && value && !input.value.trim()) input.value = value.slice(0, input.maxLength);
          }
          setImportNote("已将网页公开字段填入空白项，请核对后保存");
        } catch (error) {
          setImportNote(error instanceof Error ? error.message : "读取商品页失败，可粘贴商品资料");
        } finally { setImporting(false); }
      }}>读取公开商品页</button>
      {importNote && <p role="status">{importNote}</p>}
      <Field label="粘贴商品资料（每行一个字段）"><textarea maxLength={6000} placeholder={"商品名称：收纳盒\n商品事实：PP 材质\n卖点：可叠放\n依据：包装标签"} /></Field>
      <button type="button" onClick={event => {
        const form = event.currentTarget.form;
        const source = event.currentTarget.parentElement?.querySelector("textarea")?.value ?? "";
        const mappings: Record<string, string> = { SKU: "sku", "商品名称": "name", "商品事实": "facts",
          "卖点": "claims", "依据": "evidence", "受众": "audience", "限制": "guardrails" };
        source.split(/\r?\n/).forEach(line => {
          const match = /^\s*([^：:]+)[：:]\s*(.*)$/.exec(line);
          if (!match || !Object.hasOwn(mappings, match[1].trim())) return;
          const input = form?.elements.namedItem(mappings[match[1].trim()]) as HTMLInputElement | HTMLTextAreaElement | null;
          if (input) input.value = match[2].trim().slice(0, input.maxLength);
        });
      }}>填入表单供核对</button>
    </details>
    {assets.length > 0 && <ProductImageReview assets={assets} request={request} apply={confirmed => {
      const field = (document.getElementById(formId) as HTMLFormElement | null)?.elements.namedItem("facts") as HTMLTextAreaElement | null;
      if (field) {
        field.value = [field.value.trim(), confirmed].filter(Boolean).join("\n").slice(0, field.maxLength);
        field.focus();
      }
    }} />}
    <Field label="SKU 编号"><input name="sku" required maxLength={80} defaultValue={dossier?.sku} /></Field>
    <Field label="商品名称"><input name="name" required maxLength={120} defaultValue={dossier?.name} /></Field>
    <Field label="品类">{dossier ? <input readOnly value={categories[category].label} /> : <CategorySelect value={category} onChange={setCategory} />}</Field>
    <Field label="目标受众"><input name="audience" maxLength={300} defaultValue={dossier?.audience} /></Field>
    <Field label={`已核实的商品事实 · ${categories[category].facts}`}><textarea name="facts" required maxLength={1400} defaultValue={dossier?.facts} /></Field>
    <Field label="允许使用的卖点"><textarea name="claims" maxLength={800} defaultValue={dossier?.claims} /></Field>
    <Field label="卖点依据"><textarea name="evidence" maxLength={800} defaultValue={dossier?.evidence} /></Field>
    <Field label="禁用表达与拍摄限制"><textarea name="guardrails" maxLength={800} defaultValue={dossier?.guardrails} /></Field>
    {dossier && <input type="hidden" name="category" value={category} />}
    <button className={styles.primary} disabled={busy}>保存商品</button>
  </form>;
}

const atlasCny = (usdCents: number) => cny(usdCents * costSources.usdCny / 100);

const statusLabels: Record<Job["status"], string> = {
  queued: "待处理", working: "处理中", submitting: "提交中", submitted: "已提交", uncertain: "待核对",
  review: "待审核", approved: "已通过", rejected: "已退回", failed: "已结束",
};

function JobCard({ job, busy, now, act, openDraft }: { job: Job; busy: boolean; now: number; act: (body: object) => void; openDraft: (id: string) => void }) {
  const [checks, setChecks] = useState<Awaited<ReturnType<typeof checkDelivery>>>();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const production = job.snapshot.production;
  const mixedCut = job.snapshot.timelineCut;
  const realFootage = mixedCut ? mixedCut.clips.some(clip => clip.source === "footage" || clip.source === "external")
    : !job.snapshot.studioCut && production?.shots.some(shot => job.snapshot.bindings.some(asset => asset.id === shot.assetId && isClipAsset(asset.role)));
  const findings = production ? reviewFindings({
    ...job.snapshot.dossier, shots: production.shots,
    productIds: job.snapshot.bindings.filter(asset => asset.role === "product").map(asset => asset.id),
    lines: production.shots.flatMap(shot => {
      if (mixedCut) return mixedCut.clips.find(clip => clip.shotId === shot.id)?.captions.map(cue => cue.text) ?? [];
      const { lineA, lineB } = job.snapshot.studioCut ? studioShot(production, shot).voice : shotLines(shot, production.script);
      return [lineA, lineB];
    }),
  }) : [];
  const ready = ["review", "approved", "rejected"].includes(job.status);
  const stale = ["working", "submitting"].includes(job.status) && now - job.updated > recoveryDelayMs;
  const canPoll = job.status === "submitted" || stale || (job.mode === "mock" && ["queued", "failed"].includes(job.status));
  return <article className={styles.job}>
    <div className={styles.jobHeader}>
      <div><h3>{production?.title ?? job.snapshot.dossier.name}{!production && <small> V{job.snapshot.variant}</small>}</h3>
        <p>{job.snapshot.account.name} / {formats[job.snapshot.format].label} / {job.snapshot.duration} 秒</p>
        {production && <p>送审稿 revision {production.revision} · 此快照不会随后续改稿改变</p>}</div>
      <span className={styles.badge}>{statusLabels[job.status]}</span>
    </div>
    <p>{job.mode === "mock" ? (production ? (realFootage ? "本地混剪 · ¥0.00" : "模拟 · 分镜合成 · ¥0.00") : "模拟 · 商品静帧 · ¥0.00") : `Atlas · 预估约 ${atlasCny(job.quoted)} · 实付 ${job.actual === null ? "待对账" : atlasCny(job.actual) + "（人民币换算）"}`}</p>
    {job.error && <p role="status">{job.error}</p>}
    {job.remoteId && <p className={styles.breakable}>Atlas 任务 {job.remoteId}</p>}
    {ready && <video className={styles.video} controls preload="metadata" src={`${api}?video=${job.id}`}>
      {production && <track kind="captions" label="脚本台词" src={`${api}?subtitles=${job.id}`} default />}
    </video>}
    {ready && <FidelityReview key={job.id} job={job} request={request} />}
    {!!mixedCut?.retainedVersionIds?.length && <p className={styles.callout}>送审时明确沿用了 {mixedCut.retainedVersionIds.length} 个旧镜头版本。请以送审版本的声音和字幕为准。</p>}
    {mixedCut && <details><summary>送审时间线版本</summary><ol className={styles.reviewShots}>{mixedCut.clips.map((clip, index) =>
      <li key={clip.id}><strong>镜头 {index + 1} · {clip.title}</strong>
        <p>{timelineSources[clip.source]} · {clip.seconds} 秒{clip.voiceName ? ` · ${clip.voiceName}` : ""}</p>
        {clip.captions.map((cue, i) => <p key={i}>{cue.text}</p>)}</li>)}</ol>
    </details>}
    {production && <button onClick={() => openDraft(production.id)}>返回创作草稿</button>}
    {production && ready && <div className={styles.stack}>
      <button disabled={checking} onClick={async () => {
        setChecking(true); setCheckError("");
        try { setChecks(await request<Awaited<ReturnType<typeof checkDelivery>>>(undefined, `?deliveryCheck=${job.id}`)); }
        catch (error) { setCheckError(error instanceof Error ? error.message : "文件检查失败"); }
        finally { setChecking(false); }
      }}>{checking ? "正在检查成片…" : "检查成片文件"}</button>
      {checkError && <p role="alert">{checkError}</p>}
      {checks && <ul className={styles.reviewShots}>{checks.map(item => <li key={item.name}>
        <strong>{item.name} · {item.pass ? "通过" : "需复核"}</strong><p>{item.detail}</p>
      </li>)}</ul>}
    </div>}
    <details><summary>查看生成快照</summary><pre>{job.snapshot.prompt}</pre>
      {production && <ol className={styles.reviewShots}>{production.shots.map((shot, index) => {
        const beat = job.snapshot.studioCut ? studioShot(production, shot).voice : shotLines(shot, production.script);
        return <li key={shot.id}><strong>镜头 {index + 1} · {playbooks[production.format].stages[shot.beat]} · {mixedCut?.clips.find(clip => clip.shotId === shot.id)?.seconds ?? shot.seconds} 秒</strong>
          <p>{shot.direction}</p>{!mixedCut && beat.lineA && <p>{beat.lineA}</p>}{!mixedCut && beat.lineB && <p>{beat.lineB}</p>}</li>;
      })}</ol>}
    </details>
    {job.mode === "atlas" && job.status === "queued" && <div className={styles.actions}>
      <button disabled={busy} onClick={() => {
        if (window.confirm(`将上传已绑定的素材并提交 Atlas，人民币预估约 ${atlasCny(job.quoted)}。确认提交？`)) act({ action: "step", id: job.id, allowPaid: true });
      }}>确认提交 Atlas</button>
      <button disabled={busy} onClick={() => act({ action: "cancel", id: job.id })}>取消任务</button>
    </div>}
    {canPoll && <button disabled={busy} onClick={() => act({ action: "step", id: job.id })}>
      {stale ? "恢复任务" : job.mode === "mock" ? "渲染模拟视频" : "查询原任务"}
    </button>}
    {job.status === "uncertain" && <form className={styles.actions} onSubmit={event => {
      event.preventDefault();
      act({ action: "attach", id: job.id, remoteId: fields(event).remoteId });
    }}>
      <Field label="核实后的 Atlas 任务编号"><input name="remoteId" required maxLength={160} /></Field><button disabled={busy}>补录编号</button>
    </form>}
    {ready && <form className={styles.stack} onSubmit={event => {
      event.preventDefault();
      const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      const form = new FormData(event.currentTarget);
      act({ action: "review", id: job.id, status: submitter?.value, note: form.get("note"), checks: form.getAll("check") });
    }}>
      {findings.length > 0 && <ul className={styles.callout}>{findings.map(finding => <li key={finding}>{finding}</li>)}</ul>}
      {production && <fieldset className={styles.references}><legend>逐项审核</legend>
        {Object.entries(reviewChecklist(job.snapshot.dossier.category)).map(([key, label]) =>
          <label key={key}><input type="checkbox" name="check" value={key} defaultChecked={job.reviewChecks?.includes(key)} />{label}</label>)}
      </fieldset>}
      <Field label="审核备注"><input name="note" placeholder="核对商品、卖点、素材权利和成片" required maxLength={1000} defaultValue={job.note} /></Field>
      <div className={styles.actions}>
        <button className={styles.primary} value="approved" disabled={busy}>通过</button>
        <button value="rejected" disabled={busy}>退回</button>
        {job.status === "approved" && production && <a className={styles.button} href={`${api}?subtitles=${job.id}&download=1`}>下载 SRT 字幕</a>}
        {job.status === "approved" && production && <>
          <a className={styles.button} href={`${api}?editorProject=${job.id}`}>剪映工程内容</a>
          <a className={styles.button} href={`${api}?editorProject=${job.id}&file=meta`}>剪映工程元数据</a>
        </>}
        {job.status === "approved" && <a className={styles.button} href={`${api}?video=${job.id}&download=1`}><ArrowDownToLine size={15} /> 下载{job.mode === "mock" && !realFootage ? "模拟" : ""} MP4</a>}
      </div>
    </form>}
    {job.mode === "atlas" && job.remoteId && (ready || job.status === "failed") && <form className={styles.actions} onSubmit={event => {
      event.preventDefault();
      act({ action: "settle", id: job.id, actual: Math.round(Number(fields(event).actual) * 100) });
    }}>
      <Field label="供应商账单实付（USD）"><input type="number" name="actual" min="0" max="100000" step="0.01" required defaultValue={job.actual === null ? "" : job.actual / 100} /></Field>
      <button disabled={busy}>记账</button>
    </form>}
  </article>;
}

export function ShopWorkbench() {
  const [data, setData] = useState<Data>();
  const locationInitialized = useRef(false);
  const [apiRevision, setAPIRevision] = useState(0);
  const [view, setView] = useState("home");
  const [fromImages, setFromImages] = useState(false);
  const [startSeed, setStartSeed] = useState<VideoImageSeed>();
  const [assistantSeed, setAssistantSeed] = useState<VideoImageSeed>();
  const [assistantSessionId, setAssistantSessionId] = useState<string>();
  const [returnToAssistant, setReturnToAssistant] = useState(false);
  const [returnToImages, setReturnToImages] = useState(false);
  const [idea, setIdea] = useState<{ skuId: string; accountId?: string; format: Format; hook: string }>();
  const [launch, setLaunch] = useState<{ key: number; format?: Format; imageSeed?: VideoImageSeed; stage?: Exclude<ProjectProgress["stage"], "review">; shotId?: string }>({ key: 0 });
  const [projectDirty, setProjectDirty] = useState(false);
  const [editorMounted, setEditorMounted] = useState(false);
  const [returnToProject, setReturnToProject] = useState(false);
  const [openId, setOpenId] = useState("");
  const projectFilters = useListFilters();
  const reviewFilters = useListFilters();
  const [reviewId, setReviewId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [accountEdit, setAccountEdit] = useState("");
  const [skuId, setSkuId] = useState("");
  const [dossierEdit, setDossierEdit] = useState("");
  const [refs, setRefs] = useState<string[]>([]);
  const [format, setFormat] = useState<Format>("ugc");
  const [duration, setDuration] = useState(5);
  const [count, setCount] = useState(1);
  const [mode, setMode] = useState<"mock" | "atlas">("mock");
  const [preview, setPreview] = useState<Snapshot[]>();
  const [batchId, setBatchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const account = data?.accounts.find(item => item.id === accountId) ?? data?.accounts[0];
  const dossier = data?.dossiers.find(item => item.id === skuId && item.category === account?.category);
  const available = (data?.assets ?? []).filter(asset => dossier && (!asset.skuId || asset.skuId === dossier.id) && !isClipAsset(asset.role) && asset.role !== "voiceover" && (format === "remake" || asset.role !== "pacing"));
  const bound = refs.filter(id => available.some(asset => asset.id === id));
  const estimate = mode === "atlas" ? (data?.atlasRate ?? 0) * duration * count : 0;
  const brief = { accountId: account?.id ?? "", skuId, refs: bound, format, duration, count };

  useEffect(() => {
    request<Data>().then(setData, failure => setError(failure.message));
  }, []);

  useEffect(() => {
    if (!data) return;
    const applyLocation = () => {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("project");
      if (!id) {
        setView(current => current === "create" ? "home" : current);
        return;
      }
      const requested = params.get("stage");
      const stage = requested && ["script", "shots", "studio", "timeline"].includes(requested)
        ? requested as Exclude<ProjectProgress["stage"], "review"> : undefined;
      setOpenId(id);
      setLaunch(current => ({ key: current.key + 1, stage, shotId: params.get("shot") ?? undefined }));
      setEditorMounted(true);
      setView("create");
    };
    if (!locationInitialized.current) {
      locationInitialized.current = true;
      applyLocation();
    }
    window.addEventListener("popstate", applyLocation);
    return () => window.removeEventListener("popstate", applyLocation);
  }, [data]);

  function invalidate() {
    setPreview(undefined);
    setBatchId("");
  }

  async function perform(run: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await run();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function save(body: object | FormData, success = "已保存") {
    void perform(async () => {
      const result = await request<{ id?: string }>(body);
      const latest = await request<Data>();
      setData(latest);
      if (!(body instanceof FormData) && "action" in body && result.id) {
        if (body.action === "account") setAccountEdit(result.id);
        if (body.action === "dossier") setDossierEdit(result.id);
      }
      invalidate();
      setMessage(success);
    });
  }

  function create() {
    if (mode === "atlas" && !window.confirm(`本批预计约 ${atlasCny(estimate)}，仅覆盖当前 ${duration} 秒 × ${count} 条，不含后续重做或其他镜头。将按原币金额预留预算，每条 Atlas 任务仍须单独确认提交。`)) return;
    void perform(async () => {
      const ids = await request<string[]>({ action: "batch", ...brief, batchId, mode, confirmedTotal: estimate });
      invalidate();
      setView("jobs");
      setData(await request<Data>());
      if (mode === "mock") {
        for (const id of ids) {
          await request({ action: "step", id });
          setData(await request<Data>());
        }
      }
      setMessage("批次已创建");
    });
  }

  function focusReview(id: string) {
    reviewFilters.querySet("");
    reviewFilters.accountSet("");
    reviewFilters.skuSet("");
    reviewFilters.statusSet("");
    reviewFilters.archiveSet(data?.jobs.find(job => job.id === id)?.archived ? "archived" : "active");
    setReviewId(id);
    setView("jobs");
  }

  function updateProjectLocation(id?: string, stage?: Exclude<ProjectProgress["stage"], "review">, shotId?: string) {
    const params = new URLSearchParams();
    if (id) params.set("project", id);
    if (stage) params.set("stage", stage);
    if (shotId) params.set("shot", shotId);
    const search = params.toString();
    if (window.location.search === (search ? `?${search}` : "")) return;
    const url = search ? `/shop?${search}` : "/shop";
    if (id) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }

  function go(view: string) {
    if (view !== "create" && window.location.search) window.history.pushState(null, "", "/shop");
    setView(view);
    setError("");
    setMessage("");
    if (view === "create") setEditorMounted(true);
    if (view === "jobs") setReviewId("");
  }

  function openProject(id: string, stage?: Exclude<ProjectProgress["stage"], "review">, shotId?: string) {
    if (projectDirty && !window.confirm("当前项目有未保存的修改。切换项目？")) return;
    setProjectDirty(false);
    setOpenId(id);
    setLaunch(current => ({ key: current.key + 1, stage, shotId }));
    go("create");
  }

  function newProject(format: Format, imageSeed?: VideoImageSeed) {
    if (projectDirty && !window.confirm("当前项目有未保存的修改。开始新项目？")) return;
    setProjectDirty(false);
    setOpenId("");
    if (data) clearRecovery(newProjectRecoveryKey(data.workspaceKey));
    setIdea(undefined);
    setLaunch(current => ({ key: current.key + 1, format, imageSeed }));
    go("create");
  }

  function openProgress(project: ProjectProgress) {
    if (project.stage === "review") {
      focusReview(project.jobId ?? "");
    } else {
      openProject(project.id, project.stage, project.shotId);
    }
  }

  function startVideo(seed?: VideoImageSeed, fromImageStudio = false) {
    setFromImages(fromImageStudio);
    setStartSeed(seed);
    go("start-video");
  }

  function startAssistant() {
    setAssistantSeed(startSeed);
    setAssistantSessionId(undefined);
    go("assistant");
  }

  const tabs = [
    { id: "home", name: "开始", icon: Film },
    { id: "create", name: "视频项目", icon: Clapperboard },
    { id: "library", name: "商品与素材", icon: Package },
    { id: "images", name: "商品图制作", icon: ImageIcon },
    { id: "jobs", name: "审核与交付", icon: Layers3 },
    { id: "operations", name: "运营与评论", icon: Archive },
  ];
  const reviewFilterKey = [reviewFilters.query, reviewFilters.account, reviewFilters.sku, reviewFilters.status, reviewFilters.archive].join("|");
  const reviewFilterActive = Boolean(reviewFilters.query.trim() || reviewFilters.account || reviewFilters.sku || reviewFilters.status || reviewFilters.archive !== "active");
  useEffect(() => {
    if (!data) return;
    if (reviewFilterActive && data.jobs.length < (data.jobTotal ?? data.jobs.length)) {
      let active = true;
      request<Data>(undefined, "?jobAll=1").then(result => { if (active) setData(result); }, failure => { if (active) setError(failure.message); });
      return () => { active = false; };
    }
    if (!reviewFilterActive && data.jobs.length > 100) {
      let active = true;
      request<Data>(undefined, "?jobLimit=100").then(result => { if (active) setData(result); }, failure => { if (active) setError(failure.message); });
      return () => { active = false; };
    }
  }, [data, reviewFilterKey, reviewFilterActive]);
  const filteredJobs = data?.jobs.filter(job => reviewFilters.matches({
    title: job.snapshot.production?.title ?? job.snapshot.dossier.name, accountId: job.accountId,
    skuId: job.snapshot.dossier.id, status: job.status, archived: job.archived,
  })).sort((a, b) => Number(b.id === reviewId) - Number(a.id === reviewId)) ?? [];

  return <main className={styles.shop}>
    {view === "home" ? <header className={styles.hero}>
      <div><div className={styles.brand}><Film size={17} /> CLIPFORGE / TIKTOK SHOP</div>
        <h1>带货视频工作台</h1>
        <p>从商品和创意开始，做到一条可审核、可交付的带货视频。</p>
      </div>
      <span className={styles.badge}>{data?.atlasRate ? "Atlas 可用 · 需确认提交" : "本地试用 · 模拟生成"}</span>
    </header> : <header className={styles.compactHero}>
      <div><span className={styles.brand}><Film size={15} /> TIKTOK SHOP</span><h1>带货视频工作台</h1></div>
      <span className={styles.badge}>{data?.atlasRate ? "Atlas 可用 · 需确认提交" : "本地试用 · 模拟生成"}</span>
    </header>}
    <nav className={styles.tabs} aria-label="工作台">
      {tabs.map(({ id, name, icon: Icon }) => <button key={id} type="button" aria-current={view === id ? "page" : undefined}
        onClick={() => go(id)}><Icon size={17} />{name}</button>)}
      <details className={styles.moreNav}>
        <summary>更多</summary>
        <div>
          <button type="button" onClick={() => go("accounts")}>账号设置</button>
          <button type="button" onClick={() => go("api-connections")}>API 与模型</button>
          <button type="button" onClick={() => go("backup")}>备份与恢复</button>
          <button type="button" onClick={() => { setIdea(undefined); go("planning"); }}>商品策划</button>
        </div>
      </details>
    </nav>
    {error && <div role="alert" className={styles.error}>{error}</div>}
    {(message || busy) && <p className={styles.feedback} role="status">{busy ? "正在处理…" : message}</p>}
    {!data && !error && <p role="status">正在读取本地工作台…</p>}
    {data && view === "assistant" && <CreationAssistant accounts={data.accounts} dossiers={data.dossiers} assets={data.assets}
      seed={assistantSeed} resumeId={assistantSessionId} remember={setAssistantSessionId}
      request={request} openProject={openProject} openLibrary={sku => { setDossierEdit(sku); setReturnToAssistant(true); go("library"); }} />}
    {data && view === "home" && !data.accounts.length && <section className={styles.panel}>
      <h2>先添加一个账号</h2><p>输入你的账号名称，并选择该账号的商品品类。</p>
      <button className={styles.primary} onClick={() => go("accounts")}>去账号设置</button>
    </section>}
    {data && view === "start-video" && <VideoStartOptions back={fromImages ? () => go("images") : undefined} assistant={startAssistant} start={format => newProject(format, startSeed)}
      selection={startSeed && [
        data.dossiers.find(item => item.id === startSeed.skuId)?.name,
        ...data.assets.filter(asset => startSeed.refs.includes(asset.id)).map(asset => asset.name),
      ].filter(Boolean).join(" · ")} />}
    {data && view === "home" && data.accounts.length > 0 && !data.dossiers.length && <section className={styles.panel}>
      <h2>添加第一个商品</h2><p>账号已就绪。先保存商品名称、商品编号和你能核实的事实。</p>
      <button className={styles.primary} onClick={() => { setDossierEdit(""); go("library"); }}>去添加商品</button>
    </section>}
    {data && view === "home" && data.accounts.length > 0 && data.dossiers.length > 0 && <CreationHome filters={projectFilters} accounts={data.accounts} dossiers={data.dossiers} request={request} create={() => startVideo()} open={openProgress} review={() => go("jobs")}
      pending={data.jobs.filter(job => job.status === "review" && !job.archived).length} />}
    {data && editorMounted && <div hidden={view !== "create"}><ProductionEditor key={launch.key}
      accounts={data.accounts} dossiers={data.dossiers} assets={data.assets}
      request={request} workspaceKey={data.workspaceKey} uploadAsset={async form => {
        const asset = await request<Asset>(form);
        setData(current => current && ({ ...current, assets: [asset, ...current.assets.filter(item => item.id !== asset.id)] }));
        return asset;
      }} apiRevision={apiRevision} initialFormat={launch.format} initialStage={launch.stage} initialShotId={launch.shotId} onLocation={updateProjectLocation} imageSeed={launch.imageSeed} onDirty={setProjectDirty} onQuick={current => {
        setAccountId(current.accountId); setSkuId(current.skuId); setFormat(current.format);
        setRefs(current.refs.filter(id => data.assets.some(asset => asset.id === id && !isClipAsset(asset.role) && asset.role !== "voiceover" && (current.format === "remake" || asset.role !== "pacing"))));
        setDuration(Math.max(4, Math.min(15, current.shots.reduce((sum, shot) => sum + shot.seconds, 0) || 5)));
        setCount(1); setMode("mock"); setPreview(undefined); setBatchId("");
        setOpenId(current.id); setReturnToProject(true); go("quick");
      }}
      onLibrary={sku => { setDossierEdit(sku); setReturnToProject(true); go("library"); }}
      openId={openId} onReview={async id => {
        setData(await request<Data>()); focusReview(id);
      }} /></div>}
    {data && view === "library" && returnToAssistant && <button onClick={() => { setReturnToAssistant(false); go("assistant"); }}>返回创作助手</button>}
    {data && view === "library" && returnToImages && <button onClick={() => { setReturnToImages(false); go("images"); }}>返回商品图制作</button>}
    {data && (view === "images" || (fromImages && view === "start-video")) && <div key="shop-image-studio" hidden={view !== "images"}>
      <ProductImageStudio dossiers={data.dossiers} assets={data.assets} initialSku={dossierEdit}
        request={request} onLibrary={sku => { setDossierEdit(sku); setReturnToImages(true); go("library"); }}
        onSaved={async () => { setData(await request<Data>()); }}
        onVideo={(sku, refs) => startVideo({ skuId: sku, refs }, true)} />
    </div>}
    {data && view === "quick" && returnToProject && <div className={styles.actions}>
      <button type="button" onClick={() => { setReturnToProject(false); go("create"); }}>返回当前视频项目</button>
    </div>}
    {data && view === "quick" && <div className={styles.grid}>
      <section className={styles.panel}>
        <h2>整条成片批量试做</h2>
        <p>这是独立批次入口，按整片时长、版本数和预算推进；与项目内的创意变体及逐镜生成不同。</p>
        <div className={styles.form}>
          <Field label="账号"><select value={account?.id ?? ""} onChange={event => {
            setAccountId(event.target.value); setSkuId(""); setRefs([]); invalidate();
          }}>{data.accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
          <Field label="商品"><select value={dossier?.id ?? ""} onChange={event => {
            setSkuId(event.target.value); setRefs([]); invalidate();
          }}><option value="">选择 SKU</option>{data.dossiers.filter(item => item.category === account?.category).map(item =>
            <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</select></Field>
          <Field label="创作方式"><select value={format} onChange={event => { setFormat(event.target.value as Format); invalidate(); }}>
            {Object.entries(formats).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select></Field>
          <Field label="生成模式"><select value={mode} onChange={event => { setMode(event.target.value as typeof mode); invalidate(); }}>
            <option value="mock">本地模拟</option><option value="atlas" disabled={!data.atlasRate}>Atlas 实际生成</option></select></Field>
          <Field label="成片秒数"><input type="number" min={4} max={15} value={duration} onChange={event => { setDuration(event.target.valueAsNumber); invalidate(); }} /></Field>
          <Field label="批量版本数"><select value={count} onChange={event => { setCount(Number(event.target.value)); invalidate(); }}>
            {[1, 2, 3].map(n => <option key={n}>{n}</option>)}</select></Field>
        </div>
        {dossier && <p className={styles.callout}><strong>{categories[dossier.category].label}规则</strong><br />{categories[dossier.category].rule}</p>}
        <h3>参考素材</h3>
        <p>至少选择一张该 SKU 的商品原图。参考复刻还需一条节奏视频。</p>
        {!available.length && <button onClick={() => setView("library")}>打开商品与素材</button>}
        <div className={styles.references}>{available.map(asset => <label key={asset.id}>
          <input type="checkbox" checked={bound.includes(asset.id)} onChange={event => {
            setRefs(event.target.checked ? [...bound, asset.id] : bound.filter(id => id !== asset.id)); invalidate();
          }} /><span>{roles[asset.role]} · {asset.name}</span>
        </label>)}</div>
        <button className={styles.primary} disabled={busy || !dossier || !bound.length || !Number.isInteger(duration) || duration < 4 || duration > 15}
          onClick={() => void perform(async () => { setPreview(await request<Snapshot[]>({ action: "preview", ...brief })); setBatchId(crypto.randomUUID()); })}>检查生成方案</button>
      </section>
      <section className={styles.panel}>
        <h2>生成预览</h2>
        <dl className={styles.metrics}><div><dt>本批人民币预估</dt><dd>{mode === "atlas" ? "约 " : ""}{atlasCny(estimate)}</dd></div>
          <div><dt>账号可用预算</dt><dd>{money(Math.max(0, (account?.cap ?? 0) - (account?.committed ?? 0)))}</dd></div></dl>
        {mode === "atlas" && <small>按配置的 Atlas 每秒价 × {duration} 秒 × {count} 条，参考汇率 1 USD = {costSources.usdCny} 元（{costSources.fxDate}）。</small>}
        {mode === "mock" && <p className={styles.callout}>模拟模式使用首张商品原图生成竖屏静帧视频。可试跑任务、审核和导出。</p>}
        {!preview && <p>编译后可检查商品事实、参考编号和不同版本的开场指令。</p>}
        {preview?.map(item => <details key={item.variant} open={item.variant === 1}>
          <summary>版本 {item.variant} · {formats[item.format].label}</summary><pre>{item.prompt}</pre>
        </details>)}
        {preview && <button className={styles.primary} disabled={busy || (mode === "atlas" && estimate > (account?.cap ?? 0) - (account?.committed ?? 0))}
          onClick={create}>{mode === "mock" ? "生成模拟批次" : "创建 Atlas 待提交批次"}</button>}
      </section>
    </div>}
    {data && view === "planning" && <CreativePlanner accounts={data.accounts} dossiers={data.dossiers} assets={data.assets}
      request={request} idea={idea} open={openProject}
      review={async id => { setData(await request<Data>()); focusReview(id); }} />}
    {data && view === "operations" && <OperationsPanel accounts={data.accounts} dossiers={data.dossiers} jobs={data.jobs} request={request}
      onIdea={next => { setIdea(next); setOpenId(""); setView("planning"); }} />}
    {data && view === "accounts" && <section className={styles.panel}>
      <h2>账号档案</h2>
      <div className={styles.actions}>{data.accounts.map(item => <button key={item.id} aria-pressed={accountEdit === item.id} onClick={() => setAccountEdit(item.id)}>
        {item.name}{!item.needsName && ` · ${categories[item.category].label}`} · {money(item.committed)} / {money(item.cap)}</button>)}
        <button aria-pressed={!accountEdit} onClick={() => setAccountEdit("")}><Plus size={15} /> 新建账号</button>
      </div>
      {data.accounts.length > 0 && !data.dossiers.length && <div className={styles.toolbar}>
        <button type="button" onClick={() => { setDossierEdit(""); go("library"); }}>下一步：添加商品</button>
      </div>}
      <AccountForm key={accountEdit} account={data.accounts.find(item => item.id === accountEdit)} presenters={data.assets.filter(asset => asset.role === "presenter" && !asset.skuId)} save={save} busy={busy} />
    </section>}
    {data && view === "library" && returnToProject && <div className={styles.actions}>
      <button onClick={() => { setReturnToProject(false); go("create"); }}>返回当前视频项目</button>
    </div>}
    {data && view === "library" && dossierEdit && !returnToProject && !returnToAssistant && !returnToImages && <div className={styles.toolbar}>
      <button className={styles.primary} type="button" onClick={() => {
        const main = data.assets.find(asset => asset.skuId === dossierEdit && asset.role === "product");
        startVideo({ skuId: dossierEdit, refs: main ? [main.id] : [] });
      }}>用这个商品做视频</button>
      <button type="button" onClick={() => go("images")}>制作这个商品的图片</button>
    </div>}
    {data && view === "library" && <div className={styles.grid}>
      <section className={styles.panel}>
        <h2>共享商品档案</h2>
        <Field label="编辑商品"><select value={dossierEdit} onChange={event => setDossierEdit(event.target.value)}>
          <option value="">新建商品</option>{data.dossiers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}
        </select></Field>
        <DossierForm key={dossierEdit} assets={data.assets.filter(asset => asset.role === "product" && asset.skuId === dossierEdit)} dossier={data.dossiers.find(item => item.id === dossierEdit)} save={save} busy={busy} />
      </section>
      <section className={styles.panel}>
        <h2>参考素材库</h2>
        <form className={styles.stack} onSubmit={event => {
          event.preventDefault();
          save(new FormData(event.currentTarget), "已上传素材");
        }}>
          <Field label="素材用途"><select name="role">{Object.entries(roles).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
          <Field label="所属商品"><select name="skuId" value={dossierEdit} onChange={event => setDossierEdit(event.target.value)}>
            <option value="">共享参考素材</option>{data.dossiers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}
          </select></Field>
          <Field label="镜头用途标签"><select name="tag"><option value="">无标签</option>
            {Object.entries(assetTags).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></Field>
          <Field label="素材名称（可选）"><input name="name" maxLength={180} /></Field>
          <Field label="PNG、JPEG、MP4 或 WAV（节奏 ≤15 秒，实拍、外部视频与配音 ≤120 秒），最大 32 MB"><input name="file" type="file" accept="image/png,image/jpeg,video/mp4,video/quicktime,audio/wav,.wav" required /></Field>
          <button className={styles.primary} disabled={busy}>上传素材</button>
        </form>
        <ul className={styles.assets}>{data.assets.map(asset => <li key={asset.id}><Archive size={16} />
          <a href={`${api}?asset=${asset.id}`} target="_blank" rel="noreferrer">{asset.name}</a>
          <small>{roles[asset.role]} · {data.dossiers.find(item => item.id === asset.skuId)?.sku ?? "共享"}</small>
          <label className={styles.field}>用途标签<select aria-label={`${asset.name} 用途标签`} value={asset.tag ?? ""} disabled={busy}
            onChange={event => save({ action: "tag-asset", id: asset.id, tag: event.target.value })}>
            <option value="">无标签</option>{Object.entries(assetTags).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></label></li>)}</ul>
      </section>
    </div>}
    {view === "api-connections" && <AIConnectionsPanel request={request} onChange={() => setAPIRevision(value => value + 1)} />}
    {view === "backup" && <BackupPanel />}
    {data && view === "jobs" && <section className={styles.panel}>
      <div className={styles.jobHeader}><h2>审核与交付</h2><div className={styles.actions}>
        <button disabled={busy} onClick={() => void perform(async () => setData(await request<Data>()))}>刷新列表</button>
        <a className={styles.button} href={`${api}?costs=1`}><ArrowDownToLine size={15} />费用记录</a>
      </div></div>
      <ListFilters filters={reviewFilters} accounts={data.accounts} dossiers={data.dossiers} statuses={statusLabels} />
      <div className={styles.jobs}>{filteredJobs.map(job =>
        <div key={job.id} className={styles.stack}>
          <JobCard job={job} busy={busy} now={data.serverTime} openDraft={openProject} act={body => save(body, "任务已更新")} />
          <div><button type="button" disabled={busy} onClick={() => {
            if (reviewId === job.id) setReviewId("");
            save({ action: "set-archive", kind: "job", id: job.id, archived: !job.archived }, job.archived ? "已取消归档" : "成片记录已归档");
          }}>{job.archived ? "取消归档" : "归档成片记录"}</button></div>
        </div>)}
      </div>
      <div className={styles.toolbar}><span>已加载 {data.jobs.length} / {data.jobTotal ?? data.jobs.length} 条成片</span>
        {data.jobs.length < (data.jobTotal ?? 0) && <button type="button" disabled={busy} onClick={() => void perform(async () => {
          const offset = data.jobs.length;
          const next = await request<Data>(undefined, `?jobLimit=100&jobOffset=${offset}`);
          setData(current => current && ({ ...next, jobs: [...current.jobs, ...next.jobs] }));
        })}>加载更多成片</button>}
      </div>
      {!filteredJobs.length && <p>没有符合筛选条件的成片记录。</p>}
    </section>}
  </main>;
}
