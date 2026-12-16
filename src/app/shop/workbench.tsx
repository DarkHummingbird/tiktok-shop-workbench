"use client";

import { productRules } from "@/lib/commerce/product-rules";
import { FrozenVisionReport } from "./vision-panel";
import { factChoice, factGuides, factLimit } from "./product-facts";
import { ProductIntake } from "./product-intake";
import type { IntakeFields } from "@/lib/commerce/product-intake";
import { ProductPhotos } from "./product-photos";
import { Catalog, AssetBrowser } from "./library-browser";
import { SpendPanel } from "./spend-panel";
import { AccountPreferences } from "./creative-memory";
import { AgentModelProvider } from "./agent-model";
import { CreationAssistant } from "./creation-assistant";

import { deliveryLabel, deliveryKind } from "@/lib/commerce/delivery-label";
import { cloneElement, useCallback, useMemo, useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { ArrowDownToLine, Plus } from "lucide-react";
import { ShopFrame } from "./shop-frame";
import { destinationPath, firstVideoStep, readDestination, readVideoEntry, videoEntryPath, type Destination } from "./shop-navigation";
import { PresenterShelf, LegacyProductFields, LegacyLinks, type PresenterChoice } from "./shared-assets";
import { recoveryDelayMs, categories, formats, isClipAsset, roles, type Asset, type Category, type Dossier, type Format } from "@/lib/commerce/compiler";
import type { Job, Snapshot, workspace } from "@/lib/commerce/store";
import { playbooks, shotLines } from "@/lib/commerce/storyboard";
import { clipSourceLabel, cutSummary } from "@/lib/commerce/timeline";
import { studioShot } from "@/lib/commerce/studio";
import { reviewChecklist, reviewFindings } from "@/lib/commerce/review";
import { assetTags } from "@/lib/commerce/planning";
import type { checkDelivery } from "@/lib/commerce/delivery-check";
import type { ProjectProgress, reviewContext } from "@/lib/commerce/project-progress";
import type { VideoImageSeed } from "@/lib/commerce/product-images";
import { availableYuan, budgetLimits } from "@/lib/commerce/budget";
import { cny, costSources } from "@/lib/commerce/cost-estimate";
import { AIConnectionsPanel } from "./ai-connections-panel";
import { BackupPanel } from "./backup-panel";
import { ListFilters, useListFilters } from "./list-filters";
import { CreationHome, ProjectList, VideoStartOptions, type ProjectPosition } from "./creation-home";
import { CreativePlanner } from "./creative-planner";
import { FidelityReview, ProductImageReview } from "./visual-review";
import { OperationsPanel } from "./operations-panel";
import { ProductImageStudio } from "./product-image-studio";
import { ProductionEditor } from "./production-editor";
import { MediaConfirmationProvider } from "./media-model-select";
import { ActionConfirmationProvider, useConfirmAction } from "./action-confirm";
import styles from "./workbench.module.css";
import { clearRecovery, newProjectRecoveryKey, pendingForms, readNewProject, rememberTabAccount, tabAccount } from "./recovery";

type Data = ReturnType<typeof workspace> & { jobTotal?: number; reviewContext?: ReturnType<typeof reviewContext> };
const api = "/api/shop";
const fields = (event: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(event.currentTarget));

async function request<T>(body?: object | FormData, query = ""): Promise<T> {
  const requestId = crypto.randomUUID();
  const diagnostic = { "X-Shop-Request-Id": requestId };
  const response = await fetch(api + (query || (body ? "" : "?jobLimit=100")), body instanceof FormData ? { method: "POST", body, headers: diagnostic } : body ? {
    method: "POST", headers: { ...diagnostic, "Content-Type": "application/json" }, body: JSON.stringify(body),
  } : { cache: "no-store", headers: diagnostic });
  if (body && "action" in body && ["agent-text","recognize-product-image","make-product-images",
    "render-studio","queue-media-video","check-media-video","settle-spend"].includes(String(body.action))) {
    window.dispatchEvent(new Event("shop:budget"));
  }
  const result = await response.json();
  if (!response.ok) throw new Error(`${result.error ?? "工作台连接失败"}（诊断编号 ${result.requestId ?? requestId}）`);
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

function AssetUpload({ dossiers, uploadSku, setUploadSku, busy, save, addProduct, initialRole }: {
  initialRole?: "product" | "pacing";
  dossiers: Dossier[]; uploadSku: string; setUploadSku: (id: string) => void; busy: boolean;
  save: (form: HTMLFormElement, message: string) => void; addProduct: () => void;
}) {
  const [role, setRole] = useState<Asset["role"]>(initialRole ?? "product");
  const original = role === "product";
  const file = role === "voiceover" ? { label: "WAV 配音 ≤120 秒", accept: "audio/wav,.wav" }
    : role === "pacing" || isClipAsset(role) ? { label: role === "pacing" ? "MP4 / MOV 节奏视频 ≤15 秒" : "MP4 / MOV 视频 ≤120 秒", accept: "video/mp4,video/quicktime,.mov" }
    : { label: "PNG 或 JPEG 图片", accept: "image/png,image/jpeg" };
  return <section className={styles.panel}>
    <h2>上传到素材库</h2>
    <p>原图、拍摄素材和配音都放在这里。指定商品后，文件只供这件商品使用。</p>
    <form className={styles.stack} onSubmit={event => {
      event.preventDefault();
      save(event.currentTarget, "已上传素材");
    }}>
      <Field label="素材用途"><select name="role" value={role} onChange={event => setRole(event.target.value as Asset["role"])}>{Object.entries(roles).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Field>
      <Field label="所属商品"><select name="skuId" required={original} value={uploadSku} onChange={event => setUploadSku(event.target.value)}>
        <option value="">{original ? "请选择原图所属商品" : "共享参考素材"}</option>{dossiers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}
      </select></Field>
      {role === "presenter" && <p>{uploadSku ? "此图仅用于所选商品。若需设为账号常用角色，请将所属商品改为「共享参考素材」。" : "共享人物图会同时显示在角色库，可设为账号常用角色。"}</p>}
      {original && !uploadSku && <div>
        {dossiers.length ? <p>商品原图必须绑定商品。人物、场景等参考素材可以共享。</p>
          : <button type="button" onClick={addProduct}>去商品库添加商品</button>}
      </div>}
      <Field label="镜头用途标签"><select name="tag"><option value="">无标签</option>
        {Object.entries(assetTags).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select></Field>
      <Field label="素材名称（可选）"><input name="name" maxLength={180} /></Field>
      <Field label={file.label + "，最大 32 MB"}><input key={file.accept} name="file" type="file" accept={file.accept} required /></Field>
      <button className={styles.primary} disabled={busy || (original && !uploadSku)}>上传素材</button>
    </form>
  </section>;
}

function AccountForm({ account, presenters, save, busy, choice }: { choice?: PresenterChoice; account: Data["accounts"][number] | undefined; presenters: Data["assets"]; save: (body: object) => void; busy: boolean }) {
  const [category, setCategory] = useState<Category>(account?.category ?? "clothing");
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    const values = fields(event);
    save({ action: "account", ...values, id: account?.id, seconds: Number(values.seconds), keepBudget: !!account, cap: 0 });
  }}>
    <Field label="账号名称"><input name="name" required maxLength={100} placeholder="填写实际账号名称或 @用户名" defaultValue={account?.needsName ? "" : account?.name} /></Field>
    <Field label="品类">{account ? <input readOnly value={categories[category].label} /> : <CategorySelect value={category} onChange={setCategory} />}</Field>
    <Field label="市场"><input name="market" required maxLength={60} defaultValue={account?.market ?? "US"} /></Field>
    <Field label="口播语言"><input name="language" required maxLength={60} defaultValue={account?.language ?? "English"} /></Field>
    <Field label="口播语气"><input name="voice" required maxLength={200} defaultValue={account?.voice ?? "Warm and practical"} /></Field>
    {choice && <p className={styles.callout}>已带入角色「{choice.name}」。请核对人设和参考图，保存后应用到该账号的新创作。</p>}
    {!account && <p className={styles.callout}>这里只保存本地账号资料，无需登录 TikTok。请核对品类、市场和口播语言，保存后品类固定。新账号可免费模拟。</p>}
    <details open={choice ? true : undefined} className={styles.accountOptions}><summary>账号定位、常用角色与视频偏好</summary><div className={styles.form}>
    <Field label="账号定位"><input name="positioning" maxLength={250} defaultValue={account?.profile?.positioning} /></Field>
    <Field label="常用达人／人设"><input name="presenter" maxLength={250} defaultValue={choice?.description ?? account?.profile?.presenter} /></Field>
    <Field label="常用达人参考图"><select name="presenterAssetId" defaultValue={choice ? choice.assetId ?? "" : account?.profile?.presenterAssetId ?? ""}>
      <option value="">未绑定</option>{presenters.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></Field>
    <Field label="画面风格"><input name="style" maxLength={250} defaultValue={account?.profile?.style} /></Field>
    <Field label="默认内容策略"><input name="strategy" maxLength={250} defaultValue={account?.profile?.strategy} /></Field>
    <Field label="默认成片秒数"><input name="seconds" required type="number" min={3} max={90} defaultValue={account?.profile?.seconds ?? 15} /></Field>
    </div></details>
    {account && <input type="hidden" name="category" value={category} />}
    <button className={styles.primary} disabled={busy}>保存账号</button>
  </form>;
}

function DossierForm({ accounts, scope, initialCategory, imageRequest, dossier, assets, save, busy }: { accounts: Data["accounts"]; scope: string; initialCategory?: Category; imageRequest: typeof request; dossier?: Dossier; assets: Data["assets"]; save: (body: object, success?: string, complete?: () => void) => void; busy: boolean }) {
  const [photos, setPhotos] = useState<File[]>([]);
  const [chosenCategory, setCategory] = useState<Category>();
  const category = dossier?.category ?? chosenCategory ?? initialCategory ?? "clothing";
  const formId = useId();
  const [facts, setFacts] = useState(dossier?.facts ?? "");
  const [limits,setLimits] = useState(dossier?.guardrails ?? "");
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState("");
  const guide = factGuides[category];
  const [recognizing, setRecognizing] = useState(false);
  const generated = useRef<Partial<IntakeFields>>({});
  const categoryEdited = useRef(false);
  function fillIntake(values?: IntakeFields) {
    const form = document.getElementById(formId) as HTMLFormElement | null;
    if (!form) return "";
    const previous = generated.current;
    const next: Partial<IntakeFields> = {};
    const current = new FormData(form);
    const clearable = (key: keyof IntakeFields) => !current.get(key) || current.get(key) === previous[key];
    // A new claim must never inherit somebody else's evidence, or vice versa.
    const pairFree = clearable("claims") && clearable("evidence");
    for (const key of ["name", "facts", "claims", "evidence", "audience", "guardrails"] as const) {
      if (!clearable(key)) continue;
      const input = form.elements.namedItem(key);
      if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) continue;
      const value = (pairFree || (key !== "claims" && key !== "evidence")) ? values?.[key] : "";
      if (value) next[key] = value;
      input.value = value || "";
      if (key === "facts") setFacts(input.value);
      if (key === "guardrails") setLimits(input.value);
    }
    if (!categoryEdited.current) {
      setCategory(values?.category);
      next.category = values?.category;
    }
    generated.current = next;
    if (!values) return "";
    const extra = form.querySelector<HTMLDetailsElement>("details[data-extra]");
    if (extra && (next.audience || next.claims || next.evidence || next.guardrails)) extra.open = true;
    const categoryNote = !values.category ? "品类未识别，请手动核对。" :
      categoryEdited.current && values.category !== current.get("category") ? "模型建议品类为" + categories[values.category].label + "，已保留你选的品类。" : "";
    return "识图完成，已保留手填内容。请核对下方资料，删除没有依据的说法后再保存。" + categoryNote;
  }
  return <form id={formId} className={[styles.form, styles.dossierForm].join(" ")} onSubmit={event => {
    event.preventDefault();
    if (busy || importing || recognizing) return;
    const form = new FormData(event.currentTarget);
    if (!dossier && !String(form.get("sku") ?? "").trim()) {
      form.set("sku", "SKU-" + crypto.randomUUID().slice(0, 8).toUpperCase());
    }
    if (!photos.length) return save({ action: "dossier", ...Object.fromEntries(form), id: dossier?.id });
    form.set("action", "dossier");
    if (dossier) form.set("id", dossier.id);
    for (const photo of photos) form.append("photos", photo);
    save(form, `已保存商品和 ${photos.length} 张原图，可直接制作商品图或视频。`, () => setPhotos([]));
  }}>
    <ProductPhotos assets={assets} files={photos} change={files => {
      if (photos[0] !== files[0] && Object.keys(generated.current).length) fillIntake();
      setPhotos(files);
    }} busy={busy || recognizing} />
    {!dossier && photos[0] && <ProductIntake key={[photos[0].name, photos[0].size, photos[0].lastModified].join(":")}
      file={photos[0]} accounts={accounts} scope={scope} request={request} disabled={busy || importing}
      pending={recognizing} setPending={setRecognizing} apply={fillIntake} />}
    {!dossier && !photos.length && <p className={styles.callout}>可以先建档，稍后再补图。填写商品名，核对品类，再选一个你能确认的特点。</p>}
    {!dossier && <LegacyProductFields />}
    <details><summary>可选 · 从商品链接或粘贴的资料填入字段</summary>
      <Field label="公开商品链接"><input name="listingUrl" type="text" inputMode="url" placeholder="https://…" /></Field>
      <button type="button" disabled={busy || importing || recognizing} onClick={async event => {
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
          setFacts(String(new FormData(form).get("facts") ?? ""));
          const extra = form.querySelector<HTMLDetailsElement>("details[data-extra]");
          if (extra) extra.open = true;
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
        if (form) {
          setFacts(String(new FormData(form).get("facts") ?? ""));
          setLimits(String(new FormData(form).get("guardrails") ?? ""));
          const extra = form.querySelector<HTMLDetailsElement>("details[data-extra]");
          if (extra) extra.open = true;
        }
      }}>填入表单供核对</button>
    </details>
    {assets.length > 0 && <ProductImageReview assets={assets} request={imageRequest} apply={confirmed => {
      const field = (document.getElementById(formId) as HTMLFormElement | null)?.elements.namedItem("facts") as HTMLTextAreaElement | null;
      if (field) {
        field.value = [field.value.trim(), confirmed].filter(Boolean).join("\n").slice(0, field.maxLength);
        setFacts(field.value);
        field.focus();
      }
    }} />}
    <Field label={dossier ? "商品编号（SKU）" : "商品编号（选填）"}><input name="sku" placeholder={dossier ? "填写商品编号" : "留空自动编号"} required={!!dossier} maxLength={80} defaultValue={dossier?.sku} /></Field>
    <Field label="商品名称（必填）"><input name="name" required pattern=".*\S.*" placeholder="例如蓝色卫衣、盒装抽纸" maxLength={120} defaultValue={dossier?.name} /></Field>
    <Field label="品类">{dossier ? <input readOnly value={categories[category].label} /> : <CategorySelect value={category} onChange={value => { categoryEdited.current = true; setCategory(value); }} />}</Field>
    <div className={[styles.field, styles.factPicker].join(" ")}>
      <label htmlFor={formId + "-facts"}>商品特点（必填） · 可点选或直接修改</label>
      <p id={formId + "-hint"}>只选你能确认的特点，再点一次取消。{guide.hint}</p>
      <div className={styles.factChoices} role="group" aria-label="按品类提供的常见特点">
        {guide.options.map(option => {
          const { selected, next } = factChoice(facts, option);
          return <button key={option} type="button" aria-pressed={selected} disabled={next.length > factLimit}
            onClick={() => setFacts(next)}><span aria-hidden="true">{selected ? "✓" : "+"}</span>{option}</button>;
        })}
      </div>
      <textarea id={formId + "-facts"} name="facts" aria-describedby={formId + "-hint"} required
        placeholder={"例如：" + guide.example} maxLength={factLimit} value={facts}
        ref={field => { field?.setCustomValidity(facts.trim() ? "" : "请点选上方的一个特点，或写一句你能确认的商品信息。"); }}
        onChange={e => setFacts(e.target.value)} />
    </div>
    <details data-extra open={dossier && (dossier.audience || dossier.claims || dossier.evidence || dossier.guardrails) ? true : undefined}>
      <summary>选填 · 受众、卖点、依据和拍摄限制</summary>
      <div className={styles.form}>
        <Field label="目标受众"><input name="audience" placeholder="想把视频拍给谁看？" maxLength={300} defaultValue={dossier?.audience} /></Field>
        <Field label="允许使用的卖点"><textarea name="claims" placeholder="希望重点介绍什么？没有依据就先留空" maxLength={800} defaultValue={dossier?.claims} /></Field>
        <Field label="卖点依据"><textarea name="evidence" placeholder="在哪里能核实？例如包装标签、说明书或实拍照片" maxLength={800} defaultValue={dossier?.evidence} /></Field>
        <Field label="禁用表达与拍摄限制"><textarea name="guardrails" placeholder={"例如：" + guide.restriction} maxLength={800} onChange={e => setLimits(e.target.value)} defaultValue={dossier?.guardrails} /></Field>
        <div className={styles.flowHint}>
          <strong>本商品的拍摄规则</strong>
          <p>{productRules({category, facts, guardrails:limits}).notes}</p>
          <small>有不能拍的动作时，在限制里单独写一行「禁拍动作：倒置、浸水」，按原词核对。</small>
        </div>
      </div>
    </details>
    {dossier && <input type="hidden" name="category" value={category} />}
    <div className={styles.actions}>
      <button className={styles.primary} disabled={busy || importing || recognizing}>{busy && photos.length ? "正在保存…" : "保存商品"}</button>
      {!!photos.length && <span>同时上传 {photos.length} 张原图</span>}
    </div>
  </form>;
}

const budgetCny = (usdCents: number) => cny(usdCents * costSources.usdCny / 100);

const statusLabels: Record<Job["status"], string> = {
  queued: "待处理", working: "处理中", submitting: "提交中", submitted: "已提交", uncertain: "待核对",
  review: "待审核", approved: "已通过", rejected: "已退回", failed: "已结束",
};

function ReviewHistory({ jobId }: { jobId: string }) {
  const [records, setRecords] = useState<{ revision: number | null; status: string; note: string; created: number; ordinal?: number }[]>();
  return <details onToggle={event => {
    if (!event.currentTarget.open || records) return;
    request<{ revision: number | null; status: string; note: string; created: number; ordinal?: number }[]>(undefined, `?reviewHistory=${jobId}`)
      .then(setRecords).catch(() => setRecords([]));
  }}>
    <summary>审核历史</summary>
    {records?.length === 0 && <p>当前还没有历史审核记录。</p>}
    {!!records?.length && <ol className={styles.reviewShots}>{records.map((record, index) => <li key={record.created + index}>
      <strong>{record.status === "approved" ? "通过" : "退回"} · 草稿第 {record.revision ?? "—"} 版{record.ordinal && ` · 送审镜头 ${record.ordinal}`}</strong>
      <p>{record.note}</p><small>{new Date(record.created).toLocaleString("zh-CN")}</small>
    </li>)}</ol>}
  </details>;
}

function JobCard({ job, context, currentProduct, busy, now, act, openDraft, feedback }: { feedback: () => void; job: Job; context?: ReturnType<typeof reviewContext>[string]; currentProduct?: Dossier; busy: boolean; now: number; act: (body: object) => void; openDraft: (id: string, stage?: "shots" | "timeline", target?: string, feedback?: string) => void }) {
  const confirmAction = useConfirmAction();
  const [checks, setChecks] = useState<Awaited<ReturnType<typeof checkDelivery>>>();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const production = job.snapshot.production;
  const checklist = Object.entries(reviewChecklist(job.snapshot.dossier.category));
  const [checked, setChecked] = useState(() => checklist.filter(([key]) => job.reviewChecks?.includes(key)).length);
  const mixedCut = job.snapshot.timelineCut;
  const target = production?.shots.findIndex(s => s.id === context?.target) ?? -1;
  const summary = mixedCut && cutSummary(mixedCut.clips);
  const needsSourceCheck = !mixedCut?.clips.length || mixedCut.clips.some(clip => clipSourceLabel(clip) === "来源待核对");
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
  const canPoll = job.mode === "mock" && (stale || ["queued", "failed"].includes(job.status));
  const downloads = job.status === "approved" && <div className={styles.actions}>
    <a className={styles.button} href={`${api}?video=${job.id}&download=1`}><ArrowDownToLine size={15} />{deliveryKind(job) === "来源待核对" ? "下载 MP4（来源待核对）" : "下载" + deliveryKind(job) + " MP4"}</a>
    {production && <a className={styles.button} href={`${api}?subtitles=${job.id}&download=1`}>下载 SRT 字幕</a>}
    {production && <a className={styles.button} href={`${api}?subtitles=${job.id}&download=1&format=vtt`}>下载 VTT 字幕</a>}
    <button type="button" onClick={feedback}>录入发布表现</button>
    {production && <details><summary>剪映工程</summary>
      <a className={styles.button} href={`${api}?editorProject=${job.id}`}>剪映工程内容</a>
      <a className={styles.button} href={`${api}?editorProject=${job.id}&file=meta`}>剪映工程元数据</a>
    </details>}
  </div>;
  return <article className={styles.reviewDesk}>
    <div className={styles.reviewPlayer}>
    <div className={styles.jobHeader}>
      <div><h3>{production?.title ?? job.snapshot.dossier.name}{!production && <small> V{job.snapshot.variant}</small>}</h3>
        <p>{job.snapshot.account.name} · {job.snapshot.dossier.name}（{job.snapshot.dossier.sku}）</p>
        <p>{formats[job.snapshot.format].label} · {job.snapshot.duration} 秒 · {deliveryLabel(job)}{production && ` · 草稿第 ${production.revision} 版`}</p></div>
      <span className={styles.badge}>{statusLabels[job.status]}</span>
    </div>
    {currentProduct && (["facts","claims","evidence","guardrails"] as const).some(key => currentProduct[key] !== job.snapshot.dossier[key]) &&
      <p className={styles.sample}>送审后商品事实、卖点、证据或限制有变化。请核对商品档案和本次送审稿，旧文件不会自动更新。</p>}
    {ready && <video className={styles.video} controls preload="metadata" src={`${api}?video=${job.id}`}>
      {production && <track kind="captions" label="脚本台词" src={`${api}?subtitles=${job.id}`} default />}
    </video>}
    {production && <div className={summary?.sample || needsSourceCheck ? styles.sample : styles.callout}>
      <strong>{summary?.sample && "样片 · "}{summary?.text ?? (job.snapshot.studioCut ? "模拟制作" : "非时间线合成 · 来源待核对")}</strong>
      <p>{context && context.revision > production.revision
        ? `草稿已更新至第 ${context.revision} 版，此片取自草稿第 ${production.revision} 版。`
        : context?.changed ? "剪辑选版已变化，当前审核和下载仍以送审时的镜头为准。" : "送审快照已固定，后续修改不会影响本片。"}</p>
    </div>}
    <p>{job.mode === "mock" ? (production ? "本地合成 · 本次合成 ¥0.00" : "模拟 · 商品静帧 · ¥0.00") : `历史平台 · 预估约 ${budgetCny(job.quoted)} · 实付 ${job.actual === null ? "待对账" : budgetCny(job.actual) + "（人民币换算）"}`}</p>
    {job.error && <p role="status">{job.error}</p>}
    {job.remoteId && <p className={styles.breakable}>历史任务编号 {job.remoteId}</p>}
    </div>
    <div className={styles.reviewDecision}>
    {downloads && <><h3>交付文件</h3>{downloads}<small>在平台手动发布后，再录入播放、点击和成交数据。</small></>}
    {ready && job.status !== "review" && <p><strong>{statusLabels[job.status]} · </strong>{job.note}</p>}
    {job.snapshot.visionReport && <FrozenVisionReport report={job.snapshot.visionReport} />}
    {ready && <details key={job.status} open={job.status === "review"}>
      <summary>{job.status === "review" ? "审核本次送审版本" : "查看或修改审核结论"}</summary>
    {ready && <form className={styles.stack} onSubmit={event => {
      event.preventDefault();
      const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      if (!submitter?.value) return;
      const form = new FormData(event.currentTarget);
      act({ action: "review", id: job.id, expectedUpdated: job.updated, shotId: form.get("shotId"), status: submitter?.value, note: form.get("note"), checks: form.getAll("check") });
    }}>
      {findings.length > 0 && <ul className={styles.callout}>{findings.map(finding => <li key={finding}>{finding}</li>)}</ul>}
      {production && <fieldset className={styles.references} onChange={event => setChecked(event.currentTarget.querySelectorAll("input:checked").length)}>
        <legend>逐项审核 · 已确认 {checked} / {checklist.length}</legend>
        {checklist.map(([key, label]) =>
          <label key={key}><input type="checkbox" name="check" value={key} defaultChecked={job.reviewChecks?.includes(key)} />{label}</label>)}
      </fieldset>}
      {!!production?.shots.length && <Field label="退回位置（仅退回时使用）"><select name="shotId" aria-label="退回位置" defaultValue={context?.target ?? ""}>
        <option value="">整条片</option>
        {production.shots.map((s, i) => <option key={s.id} value={s.id}>镜头 {i+1} · {s.direction.slice(0, 24)}</option>)}
      </select></Field>}
      <Field label="审核备注（必填）"><input name="note" placeholder="核对商品、卖点、素材权利和成片" required maxLength={1000} defaultValue={job.note} /></Field>
      <div className={styles.actions}>
        <button className={styles.primary} value="approved" disabled={busy || !!production && checked !== checklist.length}>通过</button>
        <button value="rejected" disabled={busy}>退回</button>
      </div>
    </form>}
    </details>}
    {production && mixedCut && ready && <button type="button" onClick={() =>
      openDraft(production.id, "timeline", context?.target, job.status === "rejected" ? deliveryLabel(job) + " · " + job.note : undefined)}>
      {target >= 0 ? "去视觉返工 · 送审第 " + (target+1) + " 镜" : "回到剪辑演练模拟质检"}</button>}
    {ready && <FidelityReview key={job.id} job={job} request={request} />}
    {!!mixedCut?.retainedVersionIds?.length && <p className={styles.callout}>送审时明确沿用了 {mixedCut.retainedVersionIds.length} 个旧镜头版本。请以送审版本的声音和字幕为准。</p>}
    {mixedCut && <details><summary>送审时间线版本</summary><ol className={styles.reviewShots}>{mixedCut.clips.map((clip, index) =>
      <li key={clip.id}><strong>镜头 {index + 1} · {clip.title}</strong>
        <p>{clipSourceLabel(clip)} · {clip.seconds} 秒{clip.voiceName ? ` · ${clip.voiceName}` : ""}</p>
        {clip.captions.map((cue, i) => <p key={i}>{cue.text}</p>)}</li>)}</ol>
    </details>}
    {production && (job.status === "rejected" ?
      <button className={styles.primary} onClick={() => openDraft(production.id, target >= 0 ? "shots" : undefined, context?.target,
        deliveryLabel(job) + (target >= 0 ? " · 送审镜头 " + (target + 1) : " · 整条片") + " · " + job.note)}>
        {target >= 0 ? "去修改送审镜头 " + (target + 1) : "带退回意见改稿"}</button>
      : <button onClick={() => openDraft(production.id)}>返回创作草稿</button>)}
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
    {ready && <ReviewHistory jobId={job.id} />}
    {canPoll && <button disabled={busy} onClick={() => act({ action: "step", id: job.id })}>
      {stale ? "恢复任务" : "渲染模拟视频"}
    </button>}
    {job.mode === "atlas" && job.status === "queued" &&
      <button disabled={busy} onClick={() => act({ action: "cancel", id: job.id })}>取消未提交任务并释放预算</button>}
    {job.mode === "atlas" && job.status !== "queued" && job.actual === null && <form className={styles.actions} onSubmit={async event => {
      event.preventDefault();
      const actual = Math.round(Number(fields(event).actual) * 100);
      if (await confirmAction({ title: "已核实最终账单？", confirmLabel: "确认记账",
        description: `实付 USD ${(actual / 100).toFixed(2)}，记录后不可重复结算。此操作只更新本地预算。` }))
        act({ action: "settle", id: job.id, actual, confirmed: true });
    }}>
      <p>旧平台已停用，不再提交或查询。请先在原平台核对最终账单。</p>
      <Field label="实付（USD）"><input type="number" name="actual" min="0" max="100000" step="0.01" required /></Field>
      <button disabled={busy}>记账</button>
    </form>}
    </div>
  </article>;
}

function ShopWorkbenchContent() {
  const confirmAction = useConfirmAction();
  const [data, setData] = useState<Data>();
  const locationInitialized = useRef(false);
  const [apiRevision, setAPIRevision] = useState(0);
  const [view, setView] = useState("home");
  const [fromImages, setFromImages] = useState(false);
  const [startSeed, setStartSeed] = useState<VideoImageSeed>();
  const [assistantSeed, setAssistantSeed] = useState<VideoImageSeed>();
  const [assistantSessionId, setAssistantSessionId] = useState<string>();
  const [assistantUpload, setAssistantUpload] = useState<"product" | "pacing">();
  const [returnToAssistant, setReturnToAssistant] = useState(false);
  const [returnToPlanner, setReturnToPlanner] = useState(false);
  const [returnToImages, setReturnToImages] = useState(false);
  const [idea, setIdea] = useState<{ skuId: string; accountId?: string; format?: Format; hook: string; refs?: string[] }>();
  const [launch, setLaunch] = useState<{ key: number; formId?: string; format?: Format; imageSeed?: VideoImageSeed; stage?: Exclude<ProjectProgress["stage"], "review">; shotId?: string; feedback?: string }>({ key: 0 });
  const [projectDirty, setProjectDirty] = useState(false);
  const [editorMounted, setEditorMounted] = useState(false);
  const [returnToProject, setReturnToProject] = useState(false);
  const [openId, setOpenId] = useState("");
  const [scope, setScope] = useState("");
  const selectedAccount = data?.accounts.find(item => item.id === scope);
  const orderedAccounts = useMemo(() => selectedAccount && data
    ? [selectedAccount, ...data.accounts.filter(item => item.id !== scope)] : data?.accounts ?? [], [data, selectedAccount, scope]);
  const hasAccounts = Boolean(data?.accounts.length);
  useEffect(() => {
    if (!hasAccounts) return;
    let active = true;
    let serial = 0;
    const sync = () => {
      const issued = ++serial;
      request<Data["accounts"]>(undefined, "?budgets=1").then(accounts => {
        if (active && issued === serial) setData(prev => prev && JSON.stringify(prev.accounts) !== JSON.stringify(accounts)
          ? { ...prev, accounts } : prev);
      }).catch(() => { /* submission always rechecks the balance */ });
    };
    window.addEventListener("shop:budget", sync);
    window.addEventListener("focus", sync);
    return () => {
      active = false;
      window.removeEventListener("shop:budget", sync);
      window.removeEventListener("focus", sync);
    };
  }, [hasAccounts]);
  const imageRequest = useCallback(<T,>(body?: object | FormData, query?: string) => {
    if (body && "action" in body && ["make-product-images", "recognize-product-image"].includes(String(body.action))) {
      return request<T>({ ...body, accountId: scope }, query);
    }
    return request<T>(body, query);
  }, [scope]);
  const projectFilters = useListFilters({ account: scope, change: setScope });
  const projectPosition = useRef<ProjectPosition>({ key: "", pages: 1 });
  const [reviewReload, reloadReviews] = useState(0);
  const [forms, setForms] = useState<ReturnType<typeof pendingForms>>([]);
  useEffect(() => {
    if (!data || (view !== "home" && view !== "projects")) return;
    const sync = () => setForms(pendingForms(data.workspaceKey, scope));
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, [view, data, scope]);
  const reviewFilters = useListFilters({ account: scope, change: setScope });
  const [pin, setPin] = useState("");
  const [metricJob, setMetricJob] = useState("");
  const [reviewId, setReviewId] = useState("");
  const pendingReviewFocus = useRef("");
  const [accountId, setAccountId] = useState("");
  const [budgetId, setBudgetId] = useState("");
  const [accountEdit, setAccountEdit] = useState("");
  const editingAccount = data?.accounts.find(item => item.id === accountEdit);
  const [skuId, setSkuId] = useState("");
  const assetTab = view === "assets";
  const [roleFocus, setRoleFocus] = useState<string>();
  const [presenterChoice, setPresenterChoice] = useState<PresenterChoice>();
  const [libraryFocus, setLibraryFocus] = useState<{ id: string; label: string }>();
  const [uploadSku, setUploadSku] = useState("");
  const [dossierEdit, setDossierEdit] = useState("");
  const [refs, setRefs] = useState<string[]>([]);
  const [format, setFormat] = useState<Format>("ugc");
  const [duration, setDuration] = useState(5);
  const [count, setCount] = useState(1);
  const [preview, setPreview] = useState<Snapshot[]>();
  const [batchId, setBatchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const account = data?.accounts.find(item => item.id === accountId) ?? data?.accounts[0];
  const dossier = data?.dossiers.find(item => item.id === skuId && item.category === account?.category);
  const available = (data?.assets ?? []).filter(asset => dossier && (!asset.skuId || asset.skuId === dossier.id) && !isClipAsset(asset.role) && asset.role !== "voiceover" && (format === "remake" || asset.role !== "pacing"));
  const bound = refs.filter(id => available.some(asset => asset.id === id));
  const brief = { accountId: account?.id ?? "", skuId, refs: bound, format, duration, count };

  useEffect(() => {
    let active = true;
    request<Data>().then(result => {
      if (!active) return;
      setScope(tabAccount(result.workspaceKey, result.accounts));
      setData(result);
    }, failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (data) rememberTabAccount(data.workspaceKey, scope);
  }, [scope, data]);

  // Account settings have a separate edit target, including an explicit new-account form.
  useEffect(() => {
    if (view !== "accounts" || !locationInitialized.current) return;
    const params = new URLSearchParams({ view, account: accountEdit });
    const url = "/shop?" + params.toString();
    if (window.location.pathname + window.location.search !== url) window.history.replaceState(null, "", url);
  }, [view, accountEdit]);

  useEffect(() => {
    if (!data) return;
    const applyLocation = () => {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("project");
      if (!id) {
        const page = params.get("view");
        if (page === "new") {
          const formId = params.get("form") ?? "";
          const saved = readNewProject(newProjectRecoveryKey(data.workspaceKey, formId));
          if (!data.accounts.length || !data.dossiers.length ||
            (saved && !data.accounts.some(a => a.id === saved.accountId))) {
            setView("home");
            if (saved) setError("这份表单的原账号或商品资料不可用，请先检查当前工作区。");
            window.history.replaceState(null, "", "/shop");
            return;
          }
          if (saved) setScope(saved.accountId);
          const format = params.get("format");
          setOpenId("");
          setIdea(undefined);
          setLaunch(current => ({ key: current.key + 1, formId,
            format: saved?.format ?? (format && Object.hasOwn(playbooks, format) ? format as Format : undefined) }));
          setEditorMounted(true);
          setView("create");
        } else {
          if (page === "accounts") {
            const edit = params.get("account") ?? (tabAccount(data.workspaceKey, data.accounts) || (data.accounts.length === 1 ? data.accounts[0].id : ""));
            const account = data.accounts.some(a => a.id === edit) ? edit : "";
            setAccountEdit(account);
            setPresenterChoice(undefined);
            if (account && params.get("budget") === "1") {
              setScope(account);
              setBudgetId(account);
              setView("costs");
              window.history.replaceState(null, "", destinationPath("costs"));
              return;
            }
          }
          if (page === "library" && params.has("legacyProduct")) setDossierEdit("");
          setBudgetId("");
          setMetricJob(page === "operations" ? params.get("job") ?? "" : "");
          const job = page === "jobs" ? params.get("job") ?? "" : "";
          pendingReviewFocus.current = job;
          setPin(job);
          setReviewId(job);
          setError("");
          setMessage("");
          if (job) reviewFilters.reset();
          if (page === "start-video" || page === "assistant") {
            const entry = readVideoEntry(params, data);
            if (entry.invalid) {
              setError("原工作区、商品或图片已不可用，请重新选择商品。");
              setView("library");
              window.history.replaceState(null, "", destinationPath("library"));
              return;
            }
            if (page === "start-video") {
              setStartSeed(entry.seed);
              setFromImages(false);
            } else {
              setAssistantSeed(entry.seed);
              setAssistantSessionId(entry.session);
            }
          }
          setView(page === "start-video" || page === "assistant" ? page : readDestination(page));
        }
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
  }, [data, reviewFilters]);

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

  function saveUpload(form: HTMLFormElement, success: string, complete?: () => void) {
    const body = new FormData(form);
    void perform(async () => {
      const asset = await request<Asset>(body);
      if (view === "assets" && form.isConnected) setLibraryFocus({ id: asset.id, label: "本次上传" });
      setData(current => current && ({ ...current, assets: [asset, ...current.assets.filter(item => item.id !== asset.id)] }));
      // Preserve the upload destination for the next file. Never clear a replacement picked in flight.
      const file = form.elements.namedItem("file");
      const name = form.elements.namedItem("name");
      if (file instanceof HTMLInputElement && file.files?.[0] === body.get("file")) {
        file.value = "";
        if (name instanceof HTMLInputElement && name.value === body.get("name")) name.value = "";
        const persona = form.elements.namedItem("persona");
        if (persona instanceof HTMLTextAreaElement && persona.value === body.get("persona")) persona.value = "";
      }
      complete?.();
      invalidate();
      setMessage(success);
    });
  }

  function save(body: object, success = "已保存", complete?: () => void) {
    void perform(async () => {
      const result = await request<{ id?: string }>(body).catch(error => {
        if (body instanceof FormData) window.scrollTo(0, 0);
        throw error;
      });
      complete?.();
      const latest = await request<Data>().catch(() => { throw new Error("已保存，但列表刷新失败。请刷新页面核对，无需再次提交。"); });
      setData(latest);
      if (view === "jobs") {
        if ("action" in body && body.action === "review" && "id" in body && typeof body.id === "string" && "status" in body) {
          if (reviewFilters.status && reviewFilters.status !== body.status) reviewFilters.statusSet("");
          selectReview(body.id);
          setPin(body.id);
          success = body.status === "approved" ? "审核通过，可以下载本次送审版本" : "已退回，修改草稿后可重新送审";
        }
        reloadReviews(value => value + 1);
      }
      if (result.id) {
        const action = body instanceof FormData ? body.get("action") : "action" in body ? body.action : undefined;
        if (action === "account") {
          setPresenterChoice(undefined);
          setAccountEdit(result.id);
          setScope(result.id);
          if (presenterChoice) {
            go("presenters");
            success = "已保存账号人设，已有项目保持原样";
          }
          projectFilters.reset(); reviewFilters.reset();
        }
        if (action === "dossier") {
          setDossierEdit(result.id);
          setUploadSku(result.id);
          if (!(body instanceof FormData)) success = latest.assets.some(a => a.skuId === result.id && a.role === "product")
            ? "商品档案已更新" : "商品已保存。点「上传商品原图」补图后再保存，就能用它做视频。";
          window.scrollTo(0, 0);
        }
      }
      invalidate();
      setMessage(success);
    });
  }

  function create() {
    void perform(async () => {
      const ids = await request<string[]>({ action: "batch", ...brief, batchId, mode: "mock", confirmedTotal: 0 });
      invalidate();
      go("jobs");
      setData(await request<Data>());
      for (const id of ids) {
        await request({ action: "step", id });
        setData(await request<Data>());
      }
      setMessage("批次已创建");
    });
  }

  function focusReview(id: string) {
    reviewFilters.reset();
    go("jobs", id);
  }

  function updateProjectLocation(id?: string, stage?: Exclude<ProjectProgress["stage"], "review">, shotId?: string) {
    const params = new URLSearchParams();
    if (id) params.set("project", id);
    if (stage) params.set("stage", stage);
    if (shotId) params.set("shot", shotId);
    if (!id) {
      params.set("view", "new");
      if (launch.formId) params.set("form", launch.formId);
      if (launch.format) params.set("format", launch.format);
    }
    const search = params.toString();
    if (window.location.search === (search ? `?${search}` : "")) return;
    const url = search ? `/shop?${search}` : "/shop";
    if (new URLSearchParams(window.location.search).get("view") === "new") {
      window.history.replaceState(null, "", url);
    } else window.history.pushState(null, "", url);
  }

  function selectReview(id: string) {
    const search = "?view=jobs" + (id ? "&job=" + encodeURIComponent(id) : "");
    if (window.location.search !== search) window.history.pushState(null, "", "/shop" + search);
    setReviewId(id);
  }

  function go(view: string, jobId = "", seed?: VideoImageSeed, session?: string) {
    if (view !== "assets") setLibraryFocus(undefined);
    if (view !== "presenters") setRoleFocus(undefined);
    if (view !== "costs") setBudgetId("");
    if (view !== "create") {
      const path = data && (view === "assistant" || view === "start-video")
        ? videoEntryPath(view, data.workspaceKey, seed, session)
        : destinationPath(view, jobId);
      if (window.location.pathname + window.location.search !== path) window.history.pushState(null, "", path);
    }
    window.scrollTo(0, 0);
    setView(view);
    setError("");
    setMessage("");
    if (view === "create") setEditorMounted(true);
    if (view === "operations") setMetricJob(jobId);
    if (view === "jobs") { pendingReviewFocus.current = jobId; setPin(jobId); setReviewId(jobId); reloadReviews(value => value + 1); }
  }

  function openProject(id: string, stage?: Exclude<ProjectProgress["stage"], "review">, shotId?: string, feedback?: string) {
    if (projectDirty && !window.confirm("当前项目有未保存的修改。切换项目？")) return;
    setProjectDirty(false);
    setOpenId(id);
    setLaunch(current => ({ key: current.key + 1, stage, shotId, feedback }));
    go("create");
  }

  function newProject(format: Format, imageSeed?: VideoImageSeed) {
    if (projectDirty && !window.confirm("当前项目有未保存的修改或未上传的文件，确定新建视频？")) return;
    setProjectDirty(false);
    setOpenId("");
    setIdea(undefined);
    setLaunch(current => ({ key: current.key + 1, formId: crypto.randomUUID(), format, imageSeed }));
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
    go("start-video", "", seed);
  }

  function startAssistant() {
    setAssistantSeed(startSeed);
    setAssistantSessionId(undefined);
    go("assistant", "", startSeed);
  }

  function rememberAssistant(id?: string) {
    setAssistantSessionId(id);
    if (data && new URLSearchParams(window.location.search).get("view") === "assistant") {
      window.history.replaceState(null, "", videoEntryPath("assistant", data.workspaceKey, assistantSeed, id));
    }
  }

  function navigate(page: Destination) {
    if (page === "planning") setIdea(undefined);
    if (page === "accounts") {
      setPresenterChoice(undefined);
      setAccountEdit(scope || (data?.accounts.length === 1 ? data.accounts[0].id : ""));
    }
    if (page === "assets" && !assetTab) {
      setUploadSku(view === "library" ? dossierEdit : "");
      if (view !== "library") setDossierEdit("");
    }
    if (page === "images") setFromImages(false);
    if (page !== "library" && page !== "assets") {
      setReturnToProject(false);
      setReturnToImages(false);
      setReturnToPlanner(false);
      setReturnToAssistant(false);
    }
    go(page);
  }

  const nextStep = data ? firstVideoStep(data.accounts, data.dossiers, scope) : "account";
  function beginCreation() {
    if (nextStep === "account") navigate("accounts");
    else if (nextStep === "product") {
      setDossierEdit("");
      navigate("library");
    } else startVideo();
  }

  const reviewFilterActive = reviewFilters.active;
  const setReviewArchive = reviewFilters.archiveSet;
  // Direct links pin their frozen cut on the first page. Filters search the full set.
  // An explicit "load more" must not be undone by a re-render.
  const [reviewLoading, setReviewLoading] = useState(false);
  useEffect(() => {
    if (view !== "jobs") return;
    let active = true;
    setReviewLoading(true);
    const focus = pin ? "&focusJob=" + encodeURIComponent(pin) : "";
    request<Data>(undefined, reviewFilterActive ? "?jobAll=1" : "?jobLimit=100" + focus).then(result => {
      if (!active) return;
      setData(result);
      if (pin && pendingReviewFocus.current === pin) {
        pendingReviewFocus.current = "";
        const target = result.jobs.find(item => item.id === pin);
        if (target?.archived) setReviewArchive("archived");
        if (target && scope && target.accountId !== scope) setScope(target.accountId);
      }
    }, failure => { if (active) setError(failure.message); }).finally(() => { if (active) setReviewLoading(false); });
    return () => { active = false; };
  }, [view, reviewFilterActive, pin, reviewReload, setReviewArchive, scope]);
  const filteredJobs = data?.jobs.filter(job => reviewFilters.matches({
    title: job.snapshot.production?.title ?? job.snapshot.dossier.name, accountId: job.accountId,
    skuId: job.snapshot.dossier.id, status: job.status, archived: job.archived,
  })) ?? [];
  const selectedJob = reviewId ? filteredJobs.find(job => job.id === reviewId) : filteredJobs[0];

  const modeLabel = !data ? "读取设置中" : data.liveMediaEnabled ? "生成前请核对模式和费用"
    : "图片与视频 · 模拟生成";
  const setupNeeded = !!data && (!data.accounts.length || !data.dossiers.length);
  const setupEntry = view === "start-video" || view === "assistant";
  const libraryView = view === "library" || assetTab;
  const librarySku = assetTab ? uploadSku : dossierEdit;
  const libraryProduct = data?.dossiers.find(item => item.id === librarySku);
  const returning = returnToProject || returnToAssistant || returnToImages || returnToPlanner;
  const showScope = ["home","operations","projects","tasks","jobs","images","library","assets","costs","presenters"].includes(view);

  return <AgentModelProvider request={request} revision={apiRevision}><ShopFrame view={view} navigate={navigate} create={beginCreation} busy={busy || !data} mode={modeLabel}
    account={data && !!data.accounts.length && showScope &&
        <label className={styles.scope}>当前账号<select aria-label="筛选账号" value={scope} disabled={busy} onChange={event => {
          projectFilters.reset(); reviewFilters.reset(); setScope(event.target.value);
          if (view === "jobs") { setPin(""); selectReview(""); }
          if (view === "costs") setBudgetId("");
          if (view === "operations") go("operations");
        }}>
          <option value="">全部账号</option>{data.accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}>
    <main className={`${styles.shop} ${view === "create" ? styles.editorPage : ""}`}>
    {data?.temporaryPreview && <div className={styles.previewNotice} role="note">
      <strong>临时演示环境</strong>数据可能被清理，请勿填写真实密钥或存放正式项目。
    </div>}
    {data && showScope && (selectedAccount
      ? <div className={styles.accountLine}><strong>{selectedAccount.name}</strong>
        <span>{selectedAccount.market} · {selectedAccount.language} · {categories[selectedAccount.category].label}</span>
        {view !== "costs" && <span>{budgetLimits(selectedAccount).capFen ? "付费预算可用约 " + cny(availableYuan(selectedAccount, selectedAccount.committed)) : "付费预算 ¥0 · 可免费模拟"}</span>}
        {view !== "costs" && view !== "jobs" && <button className={styles.textLink} onClick={() => go("costs")}>费用与预算</button>}</div>
      : (view === "images" || view === "library") && hasAccounts && data.dossiers.length > 0 &&
        <p>商品和素材由账号共享。使用真实模型前，请在上方选择费用账号。</p>)}
    {error && <div role="alert" className={styles.error}>{error}</div>}
    {(message || busy) && <p className={styles.feedback} role="status">{busy ? "正在处理…" : message}</p>}
    {!data && !error && <p role="status">正在读取本地工作台…</p>}
    {data && !setupNeeded && view === "assistant" && <CreationAssistant scope={scope} changeScope={id => { projectFilters.reset(); reviewFilters.reset(); setScope(id); }} workspaceKey={data.workspaceKey} accounts={orderedAccounts} dossiers={data.dossiers} assets={data.assets}
      seed={assistantSeed} resumeId={assistantSessionId} remember={rememberAssistant}
      request={request} openProject={openProject} openLibrary={(sku, role) => {
        setDossierEdit(sku); setUploadSku(sku); setAssistantUpload(role);
        setReturnToAssistant(true); go(role ? "assets" : "library");
      }} />}
    {data && setupEntry && !data.accounts.length && <section className={styles.panel}>
      <h2>先添加一个账号</h2><p>输入你的账号名称，并选择该账号的商品品类。</p>
      <button className={styles.primary} onClick={() => go("accounts")}>去账号设置</button>
    </section>}
    {data && !setupNeeded && view === "start-video" && <VideoStartOptions back={fromImages ? () => go("images") : undefined} assistant={startAssistant} start={format => newProject(format, startSeed)}
      images={data.assets.filter(asset => startSeed?.refs.includes(asset.id) && (asset.role === "product" || asset.role === "scene"))}
      hasPacing={Boolean(startSeed && data.assets.some(asset => asset.role === "pacing" && (!asset.skuId || asset.skuId === startSeed.skuId)))}
      selection={startSeed && data.dossiers.find(item => item.id === startSeed.skuId)?.name} />}
    {data && setupEntry && data.accounts.length > 0 && !data.dossiers.length && <section className={styles.panel}>
      <h2>添加第一个商品</h2><p>账号已就绪。写商品名，核对品类，再选一个看得见的特点。</p>
      <button className={styles.primary} onClick={() => { setDossierEdit(""); go("library"); }}>去添加商品</button>
    </section>}
    {data && (view === "home" || view === "projects") && forms.map(({ id, form }) => {
      const owner = data.accounts.find(a => a.id === form.accountId);
      const sku = data.dossiers.find(d => d.id === form.skuId);
      const key = newProjectRecoveryKey(data.workspaceKey, id);
      return <div className={styles.resumeForm} key={key}>
        <div><strong>{form.title.trim() || "未命名视频"} · 待填写</strong>
          <p>{owner?.name ?? "原账号不存在"} · {sku?.sku ?? "未选商品"} · {formats[form.format].label} · 仅保存在本机浏览器</p></div>
        <div className={styles.actions}>
          <button type="button" disabled={!owner} onClick={() => {
            if (projectDirty && !window.confirm("有未保存的修改或未上传的文件，确定切换？")) return;
            setScope(form.accountId);
            setIdea(undefined);
            setOpenId("");
            setLaunch(current => ({ key: current.key + 1, formId: id, format: form.format }));
            go("create");
          }}>继续填写</button>
          <button type="button" className={styles.textLink} onClick={async () => {
            if (!await confirmAction({ title: "移除本机表单？", description: `将移除「${form.title || "未命名视频"}」的未建稿内容。已上传的素材和视频项目会保留。`, danger: true, confirmLabel: "移除表单" })) return;
            if (JSON.stringify(readNewProject(key)) === JSON.stringify(form)) clearRecovery(key);
            if (readNewProject(key)) setError("表单已更新或浏览器无法移除，请重新核对。");
            setForms(pendingForms(data.workspaceKey, scope));
          }}>移除表单</button>
        </div>
      </div>;
    })}
    {data && (view === "tasks" || view === "home") && <CreationHome key={view + scope}
      tasksOnly={view === "tasks"} allTasks={() => go("tasks")} scope={scope} nextStep={nextStep} begin={beginCreation}
      accounts={data.accounts} dossiers={data.dossiers} request={request} open={openProgress}
      projects={archived => {
        projectFilters.reset();
        if (archived) projectFilters.archiveSet("archived");
        go("projects");
      }} review={id => focusReview(id ?? "")} />}
    {data && view === "projects" && <ProjectList nextStep={nextStep} begin={beginCreation}
      filters={projectFilters} position={projectPosition} accounts={data.accounts}
      dossiers={data.dossiers} request={request} open={openProgress} />}
    {data && editorMounted && <div hidden={view !== "create"}><ProductionEditor key={launch.key} formId={launch.formId} visible={view === "create"} switchProject={openProject} startNew={() => startVideo()}
      accounts={orderedAccounts} dossiers={data.dossiers} assets={data.assets}
      changeAccount={id => { projectFilters.reset(); reviewFilters.reset(); setScope(id); }}
      request={request} workspaceKey={data.workspaceKey} uploadAsset={async form => {
        const asset = await request<Asset>(form);
        setData(current => current && ({ ...current, assets: [asset, ...current.assets.filter(item => item.id !== asset.id)] }));
        return asset;
      }} apiRevision={apiRevision} initialFormat={launch.format} initialStage={launch.stage} initialShotId={launch.shotId} feedback={launch.feedback} onLocation={updateProjectLocation} imageSeed={launch.imageSeed} onDirty={setProjectDirty} onQuick={current => {
        setAccountId(current.accountId); setSkuId(current.skuId); setFormat(current.format);
        setRefs(current.refs.filter(id => data.assets.some(asset => asset.id === id && !isClipAsset(asset.role) && asset.role !== "voiceover" && (current.format === "remake" || asset.role !== "pacing"))));
        setDuration(Math.max(4, Math.min(15, current.shots.reduce((sum, shot) => sum + shot.seconds, 0) || 5)));
        setCount(1); setPreview(undefined); setBatchId("");
        setReturnToProject(true); go("quick");
      }}
      onLibrary={sku => { setDossierEdit(sku); setReturnToProject(true); go("library"); }}
      openId={openId} onReview={async id => {
        focusReview(id);
      }} /></div>}
    {data && libraryView && returnToAssistant && <button onClick={() => { setReturnToAssistant(false); go("assistant", "", assistantSeed, assistantSessionId); }}>返回创作助手</button>}
    {data && libraryView && returnToImages && <button onClick={() => { setReturnToImages(false); go("images"); }}>返回商品图制作</button>}
    {data && (view === "images" || (fromImages && view === "start-video")) && <div key="shop-image-studio" hidden={view !== "images"}>
      <ProductImageStudio workspaceKey={data.workspaceKey} dossiers={data.dossiers} assets={data.assets} initialSku={dossierEdit}
        request={imageRequest} onLibrary={(sku, assetId) => { setLibraryFocus(assetId ? { id: assetId, label: "刚刚查看的版本" } : undefined); setDossierEdit(sku); setUploadSku(sku); setReturnToImages(true); go(sku ? "assets" : "library"); }}
        onSaved={async () => { setData(await request<Data>()); }}
        onPlan={(skuId, refs) => { setIdea({ skuId, refs, hook: "" }); go("planning"); }}
        onVideo={(sku, refs) => startVideo({ skuId: sku, refs }, true)} />
    </div>}
    {data && view === "quick" && returnToProject && <div className={styles.actions}>
      <button type="button" onClick={() => { setReturnToProject(false); go("create"); }}>返回当前视频项目</button>
    </div>}
    {data && view === "quick" && <div className={styles.grid}>
      <section className={styles.panel}>
        <h2>整条成片批量试做</h2>
        <p>设置整片时长和版本数，免费试跑从商品到交付的流程。</p>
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
          <Field label="成片秒数"><input type="number" min={4} max={15} value={duration} onChange={event => { setDuration(event.target.valueAsNumber); invalidate(); }} /></Field>
          <Field label="批量版本数"><select value={count} onChange={event => { setCount(Number(event.target.value)); invalidate(); }}>
            {[1, 2, 3].map(n => <option key={n}>{n}</option>)}</select></Field>
        </div>
        {dossier && <p className={styles.callout}><strong>{categories[dossier.category].label}规则</strong><br />{categories[dossier.category].rule}</p>}
        <h3>参考素材</h3>
        <p>至少选择一张该 SKU 的商品原图。参考复刻还需一条节奏视频。</p>
        {!available.length && <button onClick={() => go("library")}>打开商品库</button>}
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
        <p className={styles.callout}>本地模拟 · ¥0.00。使用首张商品原图生成竖屏静帧视频，可试跑审核和导出。需要生成动态镜头时，请进入视频创作。</p>
        {!preview && <p>编译后可检查商品事实、参考编号和不同版本的开场指令。</p>}
        {preview?.map(item => <details key={item.variant} open={item.variant === 1}>
          <summary>版本 {item.variant} · {formats[item.format].label}</summary><pre>{item.prompt}</pre>
        </details>)}
        {preview && <button className={styles.primary} disabled={busy} onClick={create}>生成模拟批次</button>}
      </section>
    </div>}
    {data && (view === "planning" || (returnToPlanner && libraryView)) && <div hidden={view !== "planning"}>
      <CreativePlanner accounts={orderedAccounts} dossiers={data.dossiers} assets={data.assets}
        addAccount={() => navigate("accounts")}
        addProduct={id => { projectFilters.reset(); reviewFilters.reset(); setScope(id); setDossierEdit(""); navigate("library"); }}
        uploadOriginal={sku => { setUploadSku(sku); setReturnToPlanner(true); go("assets"); }}
        request={request} idea={idea} open={openProject}
        syncAccount={id => { if (scope !== id) { projectFilters.reset(); reviewFilters.reset(); setScope(id); } }}
        review={async id => { setData(await request<Data>()); focusReview(id); }} />
    </div>}
    {data && libraryView && returnToPlanner && <button onClick={() => { setReturnToPlanner(false); go("planning"); }}>返回视频策划</button>}
    {data && view === "operations" && <OperationsPanel accounts={data.accounts} dossiers={data.dossiers} scope={scope} request={request}
      selection={metricJob} select={id => {
        setMetricJob(id);
        window.history.replaceState(null, "", destinationPath("operations", id));
      }} review={id => id ? focusReview(id) : navigate("jobs")} addProduct={() => { setDossierEdit(""); navigate("library"); }}
      onIdea={next => { setIdea(next); setOpenId(""); go("planning"); }} />}
    {data && view === "accounts" && <section className={styles.panel}>
      <h2>账号档案</h2>
      <div className={styles.actions}>{data.accounts.map(item => <button key={item.id} aria-pressed={accountEdit === item.id} onClick={() => { setPresenterChoice(undefined); setAccountEdit(item.id); }}>
        {item.name}{!item.needsName && ` · ${categories[item.category].label}`}</button>)}
        <button aria-pressed={!accountEdit} onClick={() => { setPresenterChoice(undefined); setAccountEdit(""); }}><Plus size={15} /> 新建账号</button>
      </div>
      {!presenterChoice && editingAccount && firstVideoStep(data.accounts, data.dossiers, editingAccount.id) === "product" && <div className={styles.toolbar}>
        <strong>{editingAccount.name} 还没有可用的{categories[editingAccount.category].label}商品</strong>
        <button type="button" className={styles.primary} onClick={() => {
          projectFilters.reset(); reviewFilters.reset(); setScope(editingAccount.id);
          setDossierEdit(""); navigate("library");
        }}>下一步：添加商品</button>
      </div>}
      {presenterChoice && <button type="button" disabled={busy} onClick={() => { setPresenterChoice(undefined); go("presenters"); }}>取消并返回角色库</button>}
      {!accountEdit && data.accounts.length > 0 && <h3>填写新账号资料</h3>}
      <AccountForm key={accountEdit + (presenterChoice?.name ?? "")} choice={presenterChoice} account={editingAccount} presenters={data.assets.filter(asset => asset.role === "presenter" && !asset.skuId)} save={save} busy={busy} />
      {!presenterChoice && data.accounts.filter(item => item.id === accountEdit).map(item => <div key={item.id} className={styles.stack}>
        <div className={styles.toolbar}><strong>{budgetLimits(item).capFen ? "付费预算可用约 " + cny(availableYuan(item, item.committed)) : "付费预算 ¥0 · 可免费模拟"}</strong>
          <button type="button" disabled={busy} onClick={() => {
            setScope(item.id); setBudgetId(item.id); go("costs");
          }}>去费用与预算调整</button></div>
        <AccountPreferences account={item} dossiers={data.dossiers} request={request} />
      </div>)}
    </section>}
    {data && libraryView && returnToProject && <div className={styles.actions}>
      <button onClick={() => { setReturnToProject(false); go("create"); }}>返回当前视频项目</button>
    </div>}
    {data && view === "presenters" && <PresenterShelf accounts={data.accounts} assets={data.assets} scope={scope} busy={busy} save={saveUpload}
      focusId={roleFocus} update={(id, persona) => save({ action: "presenter-profile", id, persona }, "已保存角色人设，已有账号和项目保持原样")}
      assign={(id, choice) => { setAccountEdit(id); setPresenterChoice(choice); go("accounts"); }} />}
    {data && libraryView && !(assetTab && returning) && (dossierEdit || libraryProduct) && <div className={styles.toolbar}>
      {assetTab
        ? <button type="button" onClick={() => {
          if (!dossierEdit && uploadSku) setDossierEdit(uploadSku);
          go("library");
        }}>{dossierEdit && dossierEdit !== uploadSku ? "返回原档案 · " + data.dossiers.find(item => item.id === dossierEdit)?.sku : "返回商品档案"}</button>
        : <button type="button" onClick={() => { setUploadSku(dossierEdit); go("assets"); }}>查看关联素材</button>}
      {libraryProduct && <>
        <strong>{assetTab ? "上传目标" : "当前商品"} · {libraryProduct.name}（{libraryProduct.sku}）</strong>
        {!returning && <button type="button" onClick={() => {
          setDossierEdit(librarySku); navigate("images");
        }}>制作这个商品的图片</button>}
        {!returning && !assetTab && <button className={styles.primary} type="button" onClick={() => {
          const main = data.assets.find(asset => asset.skuId === librarySku && asset.role === "product");
          startVideo({ skuId: librarySku, refs: main ? [main.id] : [] });
        }}>用这个商品做视频</button>}
      </>}
    </div>}
    {data && libraryView && <div hidden={assetTab}><div className={styles.catalogLayout}>
      <Catalog assets={data.assets} dossiers={data.dossiers} category={selectedAccount?.category} selected={dossierEdit} choose={setDossierEdit} />
      <section className={styles.panel}>
        <h2>{dossierEdit ? "商品档案" : "新建商品"}</h2>
        {selectedAccount && dossierEdit && data.dossiers.find(d => d.id === dossierEdit)?.category !== selectedAccount.category &&
          <p className={styles.sample}>此商品与当前账号品类不同。请先切换到匹配的账号再生成。</p>}
        <DossierForm accounts={data.accounts} scope={scope} initialCategory={selectedAccount?.category ?? (data.accounts.length === 1 ? data.accounts[0].category : undefined)} imageRequest={imageRequest} key={dossierEdit} assets={data.assets.filter(asset => asset.role === "product" && !asset.imageKind && asset.skuId === dossierEdit)} dossier={data.dossiers.find(item => item.id === dossierEdit)} save={save} busy={busy} />
      </section>
    </div></div>}
    {data && assetTab && <div className={styles.assetLayout}>
      <AssetUpload initialRole={returnToAssistant ? assistantUpload : undefined} dossiers={data.dossiers} uploadSku={uploadSku} setUploadSku={setUploadSku}
        busy={busy} save={saveUpload} addProduct={() => { setDossierEdit(""); go("library"); }} />
      <AssetBrowser key={uploadSku + ":" + (libraryFocus?.id ?? "")} selected={uploadSku} assets={data.assets} dossiers={data.dossiers} busy={busy}
        request={request} focus={libraryFocus} onUseImage={returning ? undefined : (skuId, id) => startVideo({ skuId, refs: [id] })}
        openProduct={returning ? undefined : sku => { setDossierEdit(sku); go("library"); }}
        openRole={returning ? undefined : id => { setRoleFocus(id); navigate("presenters"); }}
        tag={(id, tag) => save({ action: "tag-asset", id, tag })} />
    </div>}
    {view === "costs" && <SpendPanel key={scope} addAccount={() => navigate("accounts")} budgetId={budgetId} editBudget={setBudgetId}
      scope={scope} request={request} refresh={setData} review={focusReview} />}
    {view === "api-connections" && <AIConnectionsPanel request={request} onChange={() => setAPIRevision(value => value + 1)} />}
    {view === "backup" && <><BackupPanel /><LegacyLinks /></>}
    {data && view === "jobs" && <section className={styles.panel}>
      <div className={styles.jobHeader}><h2>送审记录</h2><div className={styles.actions}>
        <button disabled={busy || reviewLoading} onClick={() => reloadReviews(value => value + 1)}>刷新列表</button>
        {data.jobs.length > 0 && <button onClick={() => go("costs")}>费用与预算</button>}
      </div></div>
      {(data.jobs.length > 0 || reviewFilters.localActive) && <ListFilters compact filters={reviewFilters} accounts={data.accounts} dossiers={data.dossiers} statuses={statusLabels} />}
      {reviewLoading && <p role="status">正在核对送审版本…</p>}
      {!reviewLoading && reviewId && !selectedJob && <p role="alert" className={styles.sample}>
        指定送审稿不存在或已被筛选隐藏。请选择列表中的其他版本，或
        <button onClick={() => { reviewFilters.reset(); setScope(""); setPin(""); selectReview(""); }}>返回全部记录</button>
      </p>}
      {!reviewLoading && filteredJobs.length > 0 && <div className={styles.reviewLayout}>
        <aside className={styles.reviewRail} aria-label="送审版本">
          {filteredJobs.map(job => <button key={job.id} type="button" disabled={busy}
            aria-pressed={selectedJob?.id === job.id} onClick={() => selectReview(job.id)}>
            <span>{statusLabels[job.status]} · {deliveryLabel(job)}</span>
            <strong>{job.snapshot.production?.title ?? job.snapshot.dossier.name}</strong>
            <small>{job.snapshot.account.name} · {job.snapshot.dossier.sku}</small>
          </button>)}
        </aside>
        {selectedJob && <div key={selectedJob.id + ":" + selectedJob.updated} className={styles.stack}>
          <JobCard feedback={() => go("operations", selectedJob.id)} job={selectedJob} currentProduct={data.dossiers.find(item => item.id === selectedJob.snapshot.dossier.id)} context={data.reviewContext?.[selectedJob.id]} busy={busy} now={data.serverTime} openDraft={openProject} act={body => save(body, "任务已更新")} />
          <div><button type="button" disabled={busy} onClick={() => {
            selectReview("");
            save({ action: "set-archive", kind: "job", id: selectedJob.id, archived: !selectedJob.archived }, selectedJob.archived ? "已取消归档" : "成片记录已归档");
          }}>{selectedJob.archived ? "取消归档" : "归档成片记录"}</button></div>
        </div>}
      </div>}
      {data.jobs.length > 0 && <div className={styles.toolbar}><span>已加载 {data.jobs.length} / {data.jobTotal ?? data.jobs.length} 条成片</span>
        {!reviewLoading && data.jobs.length < (data.jobTotal ?? 0) && <button type="button" disabled={busy} onClick={() => void perform(async () => {
          const offset = data.jobs.length;
          const next = await request<Data>(undefined, `?jobLimit=100&jobOffset=${offset}&focusJob=${encodeURIComponent(pin)}`);
          setData(current => current && ({ ...next, jobs: [...current.jobs, ...next.jobs],
            reviewContext: { ...current.reviewContext, ...next.reviewContext } }));
        })}>加载更多成片</button>}
      </div>}
      {!reviewLoading && !filteredJobs.length && !reviewId && (data.jobs.length || reviewFilters.localActive
        ? <p>没有符合筛选条件的成片记录。</p>
        : <div className={styles.emptyProjects}>
          <h3>{scope ? "当前账号还没有送审稿" : "还没有送审稿"}</h3>
          <p>在视频项目中完成剪辑并送审，就能在这里核对版本、审核和下载成片。</p>
          <button type="button" onClick={() => navigate("projects")}>查看视频项目</button>
        </div>)}
    </section>}
    </main>
  </ShopFrame></AgentModelProvider>;
}

export function ShopWorkbench() {
  return <MediaConfirmationProvider><ActionConfirmationProvider><ShopWorkbenchContent /></ActionConfirmationProvider></MediaConfirmationProvider>;
}
