"use client";

import { CostPreview } from "./cost-preview";
import { imageEstimate } from "@/lib/commerce/cost-estimate";
import Image from "next/image";
import { confirmMedia, MediaModelSelect } from "./media-model-select";
import type { MediaChoice } from "@/lib/commerce/media-catalog";
import { createPortal } from "react-dom";
import { PlannerSlotList } from "@/lib/vendor/image-studio/planner-slot-list";
import { ResultPreviewButton } from "@/lib/vendor/image-studio/result-preview-button";
import { LightboxInner } from "@/lib/vendor/image-studio/lightbox-viewport";
import { useCloseOnEscape } from "@/lib/vendor/image-studio/close-on-escape";
import { usePreventBackgroundScroll } from "@/lib/vendor/image-studio/prevent-background-scroll";
import { useGlobalClickSuppression } from "@/lib/vendor/image-studio/click-suppression";
import { FinalSelectionButton } from "@/lib/vendor/image-studio/final-selection-button";
import type { mockProductImagePlan } from "@/lib/commerce/product-image-plan";
import { analyzeBorderWhiteness, type BorderWhitenessResult } from "@/lib/vendor/image-studio/border-whiteness";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Asset, Dossier } from "@/lib/commerce/compiler";
import { imageKinds, imageLayouts, imageStyles, type ImageKind, type ImageStyle, type ImageLayout, type ProductImage } from "@/lib/commerce/product-images";
import styles from "./workbench.module.css";

const media = "/api/shop";
const imageUrl = (id: string) => `${media}?imageVersion=${encodeURIComponent(id)}`;
const status = { pending: "待审核", approved: "已通过", rejected: "已退回" };

function MainImageBackgroundCheck({ versionId, pending, purify }: { versionId: string; pending: boolean; purify: () => void }) {
  const [result, setResult] = useState<BorderWhitenessResult>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    setError("");
    try {
      const image = new window.Image();
      image.src = `${media}?imageVersion=${versionId}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("当前浏览器无法读取图片像素");
      context.drawImage(image, 0, 0);
      setResult(analyzeBorderWhiteness(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "图片检测失败");
    } finally {
      setBusy(false);
    }
  }

  return <div className={styles.callout}>
    <button type="button" disabled={busy} onClick={() => void check()}>{busy ? "正在检查…" : "检查主图白底"}</button>
    {result && <p role="status">
      主图边缘：{result.status === "pass" ? "接近纯白" : result.status === "near-white" ? "近白底" : "非白底"} · 白色像素 {(result.whiteRatio * 100).toFixed(1)}%
    </p>}
    {error && <p role="alert">{error}</p>}
    {result && <button type="button" disabled={pending} onClick={purify}>白底提纯并另存</button>}
    <p>按 ImageStudio 的边缘像素规则检查。请另行核对主体周围是否有杂色、包装是否完整。</p>
  </div>;
}

export function ProductImageStudio({ dossiers, assets, initialSku, request, onLibrary, onSaved, onVideo }: {
  dossiers: Dossier[]; assets: Asset[]; initialSku: string;
  request: <T>(body?: object, query?: string) => Promise<T>;
  onLibrary: (sku: string) => void; onSaved: () => Promise<void>;
  onVideo: (sku: string, refs: string[]) => void;
}) {
  const [generateModel, setGenerateModel] = useState<MediaChoice>();
  const [editModel, setEditModel] = useState<MediaChoice>();
  const [sku, setSku] = useState(initialSku || dossiers[0]?.id || "");
  const [source, setSource] = useState("");
  const [kind, setKind] = useState<ImageKind>("main");
  const [style, setStyle] = useState<ImageStyle>("neutral");
  const [layout, setLayout] = useState<ImageLayout>("standard");
  const [brief, setBrief] = useState("");
  const [parent, setParent] = useState<ProductImage>();
  const [versions, setVersions] = useState<ProductImage[]>([]);
  const [plan, setPlan] = useState<ReturnType<typeof mockProductImagePlan>>();
  const [planSlot, setPlanSlot] = useState<string>();
  const [batchSlots, setBatchSlots] = useState<string[]>([]);
  const [videoRefs, setVideoRefs] = useState<{main: string; scene: string}>();
  const [previewId, setPreviewId] = useState("");
  const [finals, setFinals] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState("");
  const [checked, setChecked] = useState(false);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const videoSelection = useRef<HTMLElement>(null);
  const choosingVideoRefs = Boolean(videoRefs);
  useEffect(() => { if (choosingVideoRefs) videoSelection.current?.scrollIntoView({ block: "nearest" }); }, [choosingVideoRefs]);
  const form = useRef<HTMLFormElement>(null);
  const attempt = useRef<{ input: string; id: string }>(null);
  const batchAttempts = useRef(new Map<string, string>());
  const product = dossiers.find(item => item.id === sku);
  const originals = assets.filter(item => item.skuId === sku && item.role === "product");
  const sourceId = originals.find(item => item.id === source)?.id
    ?? originals.find(item => !versions.some(version => version.assetId === item.id))?.id ?? originals[0]?.id ?? "";
  const visible = versions.filter(item => item.skuId === sku && item.kind === kind && (!planSlot || item.planSlot === planSlot));
  const version = visible.find(item => item.id === selected) ?? visible.find(item => item.assetId) ?? visible[0];
  const previewIndex = visible.findIndex(item => item.id === previewId);
  const previewOpen = previewIndex >= 0;
  function movePreview(delta: number) {
    const next = visible[(previewIndex + delta + visible.length) % visible.length];
    setPreviewId(next.id);
    select(next.id);
  }
  useCloseOnEscape(previewOpen, () => setPreviewId(""));
  usePreventBackgroundScroll(previewOpen);
  useGlobalClickSuppression();
  useEffect(() => {
    if (!previewOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const delta = event.key === "ArrowLeft" ? -1 : 1;
      const next = visible[(previewIndex + delta + visible.length) % visible.length];
      setPreviewId(next.id);
      select(next.id);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewOpen, previewIndex, visible]);
  const selectedPlan = plan?.plans.find(item => item.slot === planSlot);
  const finalSlot = version?.planSlot ?? version?.kind;
  const isFinal = Boolean(version && finalSlot && finals[finalSlot] === version.id);
  const savedMain = versions.find(item => item.kind === "main" && item.assetId && finals[item.planSlot ?? item.kind] === item.id)
    ?? versions.find(item => item.kind === "main" && item.assetId);
  const savedScene = versions.find(item => item.kind === "scene" && item.assetId && finals[item.planSlot ?? item.kind] === item.id)
    ?? versions.find(item => item.kind === "scene" && item.assetId);

  useEffect(() => {
    if (!sku) return;
    let active = true;
    const key = encodeURIComponent(sku);
    Promise.all([request<ProductImage[]>(undefined, `?productImages=${key}`),
      request<Record<string, string>>(undefined, `?productImageFinals=${key}`)]).then(
      ([list, picked]) => { if (active) { setVersions(list); setFinals(picked); setLoading(false); } },
      failure => { if (active) { setError(failure.message); setLoading(false); } },
    );
    return () => { active = false; };
  }, [sku, request]);

  function select(id: string) {
    setSelected(id);
    setChecked(false);
    setNote("");
  }

  async function operate(work: () => Promise<void>) {
    setPending(true);
    setError("");
    setMessage("");
    try { await work(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "操作失败，请重试"); }
    finally { setPending(false); }
  }

  const activeModel = parent ? editModel : generateModel;
  const singleEstimate = activeModel && imageEstimate(activeModel, parent ? 1 : 2, parent ? 2 : 1,
    kind === "main" ? 1024 : 900, kind === "main" ? 1024 : 1200);
  const batchEstimate = generateModel && batchSlots.reduce<ReturnType<typeof imageEstimate> | undefined>((total, slot) => {
    const main = slot === "TTM01";
    const part = imageEstimate(generateModel, 2, 1, main ? 1024 : 900, main ? 1024 : 1200);
    return { ...part, lower: (total?.lower ?? 0) + part.lower, upper: (total?.upper ?? 0) + part.upper,
      basis: `${batchSlots.length} 个图位，每个生成 2 张，每次请求送 1 张参考图` };
  }, undefined);

  function generate(event: FormEvent) {
    event.preventDefault();
    if (!product || !sourceId) return;
    const modelChoice = parent ? editModel : generateModel;
    if (!confirmMedia({ choice: modelChoice, estimate: singleEstimate })) return;
    const fields = { modelChoice, confirmed: true, skuId: sku, sourceId, kind, style: kind === "main" ? "neutral" : style, layout, planSlot, brief, parentId: parent?.id };
    const key = JSON.stringify(fields);
    if (attempt.current?.input !== key) attempt.current = { input: key, id: crypto.randomUUID() };
    const requestId = attempt.current.id;
    void operate(async () => {
      const list = await request<ProductImage[]>({ action: "make-product-images", requestId, ...fields });
      setVersions(items => [...list, ...items.filter(item => !list.some(created => created.id === item.id))]);
      setSource(sourceId);
      select(list[0].id);
      setParent(undefined);
      attempt.current = null;
      setMessage(modelChoice?.mode === "live" ? "版本已生成，可以选图审核。" : "模拟版本已生成，可以选图审核。");
    });
  }

  function generateBatch() {
    if (!sourceId || !batchSlots.length || !confirmMedia({ choice: generateModel, estimate: batchEstimate })) return;
    void operate(async () => {
      setSource(sourceId);
      setParent(undefined);
      for (const slot of batchSlots) {
        const fields = { modelChoice: generateModel, confirmed: true, skuId: sku, sourceId, kind: slot === "TTM01" ? "main" : "scene",
          style: slot === "TTM01" ? "neutral" : style, layout, brief, planSlot: slot };
        const key = JSON.stringify(fields);
        const requestId = batchAttempts.current.get(key) ?? crypto.randomUUID();
        batchAttempts.current.set(key, requestId);
        const list = await request<ProductImage[]>({ action: "make-product-images", requestId, ...fields });
        setVersions(items => [...list, ...items.filter(item => !list.some(created => created.id === item.id))]);
        setBatchSlots(items => items.filter(item => item !== slot));
        batchAttempts.current.delete(key);
      }
      selectPlanSlot(batchSlots[0]);
      setMessage(`已生成 ${batchSlots.length} 个图片位的${generateModel?.mode === "live" ? "" : "模拟"}版本，可逐个选片。`);
    });
  }

  function selectPlanSlot(slot: string) {
    setPlanSlot(slot);
    setKind(slot === "TTM01" ? "main" : "scene");
    setParent(undefined);
    select("");
  }

  function preparePlan() {
    void operate(async () => {
      const next = await request<ReturnType<typeof mockProductImagePlan>>(undefined, `?productImagePlan=${encodeURIComponent(sku)}`);
      setPlan(next);
      setBatchSlots([]);
      selectPlanSlot(next.plans[0].slot);
      setMessage("已生成六个图片位的模拟策划，可以选择图片位开始制作。");
    });
  }

  function purify() {
    if (!version) return;
    void operate(async () => {
      const next = await request<{ version: ProductImage | null; modifiedPixels: number }>({ action: "purify-product-image", id: version.id });
      if (!next.version) { setMessage("边缘已经是白色，没有生成重复版本。"); return; }
      const created = next.version;
      setVersions(items => [created, ...items]);
      select(created.id);
      setMessage(`已将 ${next.modifiedPixels} 个边缘背景像素提纯并另存，原图保留。`);
    });
  }

  function review(decision: "approved" | "rejected") {
    if (!version) return;
    void operate(async () => {
      const updated = await request<ProductImage>({ action: "review-product-image", id: version.id, decision, note, checked });
      setVersions(items => items.map(item => item.id === updated.id ? updated : item));
      setMessage(decision === "approved" ? "已审核通过，可以保存回素材库。" : "已退回，可以选其他版本或另存编辑版。");
    });
  }

  function save() {
    if (!version) return;
    void operate(async () => {
      const updated = await request<ProductImage>({ action: "save-product-image", id: version.id });
      setVersions(items => items.map(item => item.id === updated.id ? updated : item));
      await onSaved();
      setMessage("已保存回商品素材库。");
    });
  }

  function useForVideo() {
    const main = version?.kind === "main" && version.assetId ? version.assetId : savedMain?.assetId;
    const scene = version?.kind === "scene" && version.assetId ? version.assetId : savedScene?.assetId;
    const fallback = version?.sourceId ?? sourceId;
    setVideoRefs({ main: main ?? fallback, scene: scene ?? "" });
  }

  return <div className={styles.stack}>
    <section className={styles.panel}>
      <div className={styles.jobHeader}><div><h2>商品图制作</h2><p>从 SKU 原图制作主图和场景参考图，审核后可带进视频项目。</p></div><span className={styles.badge}>本地模拟</span></div>
      <form ref={form} className={styles.stack} onSubmit={generate}>
        <div className={styles.form}>
          <label className={styles.field}>制作商品<select value={sku} disabled={pending} onChange={event => {
            setSku(event.target.value); setVideoRefs(undefined); setBatchSlots([]); setPreviewId(""); batchAttempts.current.clear(); setSource(""); setVersions([]); setPlan(undefined); setPlanSlot(undefined); setFinals({}); setParent(undefined); select(""); setLoading(Boolean(event.target.value)); setError(""); setMessage("");
          }}><option value="">请选择商品</option>{dossiers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</select></label>
          <label className={styles.field}>原图<select value={sourceId} disabled={pending || Boolean(parent)} onChange={event => setSource(event.target.value)}>
            {!originals.length && <option value="">请先上传原图</option>}{originals.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
        </div>
        {!sourceId && <div><button type="button" onClick={() => onLibrary(sku)}>{product ? "去素材库补原图" : "去商品与素材添加商品"}</button></div>}
        <div className={styles.toolbar}><button type="button" disabled={pending || !product} onClick={preparePlan}>生成 TikTok 商品图策划</button>
          {planSlot && <button type="button" disabled={pending} onClick={() => { setPlanSlot(undefined); setParent(undefined); select(""); }}>退出图片位制作</button>}
        </div>
        {plan && <section className={styles.stack} aria-label="商品图图片位">
          <p>{plan.parsed.title} · 六个图片位（模拟策划）</p>
          <div className={styles.toolbar}>
            <button type="button" disabled={pending} onClick={() => setBatchSlots(plan.plans.map(item => item.slot))}>全选图片位</button>
            <button type="button" disabled={pending || !batchSlots.length} onClick={() => setBatchSlots([])}>清空选择</button>
            <button type="button" disabled={pending || loading || !sourceId || !batchSlots.length} onClick={generateBatch}>批量生成{batchSlots.length ? ` ${batchSlots.length} 个图片位` : ""}</button>
          </div>
          {batchSlots.length > 0 && <CostPreview label="所选图位批量费用" estimate={batchEstimate} simulation={generateModel?.mode !== "live"} />}
          <div className={styles.imagePlanSlots}>
            <PlannerSlotList imagePlans={plan.plans} selectedPlanIndex={plan.plans.findIndex(item => item.slot === planSlot)}
              batchSelectedIndexes={plan.plans.flatMap((item, index) => batchSlots.includes(item.slot) ? [index] : [])}
              toggleBatchPlan={index => {
                const slot = plan.plans[index].slot;
                setBatchSlots(items => items.includes(slot) ? items.filter(item => item !== slot) : [...items, slot]);
              }} selectPlan={index => selectPlanSlot(plan.plans[index].slot)}
              thumbnails={Object.fromEntries(plan.plans.flatMap(item => {
                const latest = versions.find(version => version.planSlot === item.slot);
                return latest ? [[item.slot, latest.id]] : [];
              }))} mediaUrl={imageUrl} disabled={pending} />
          </div>
          {selectedPlan && <details><summary>查看当前图片位方案</summary><p>{selectedPlan.planMarkdown}</p></details>}
        </section>}
        <div className={styles.toolbar} aria-label="图片用途" role="group">{(Object.keys(imageKinds) as ImageKind[]).map(key =>
          <button type="button" aria-pressed={kind === key} disabled={pending} key={key} onClick={() => { setKind(key); setPlanSlot(undefined); setParent(undefined); select(""); }}>
            {imageKinds[key]}
          </button>)}</div>
        <div className={styles.form}>
          {kind === "scene" && <label className={styles.field}>场景色调<select value={style} disabled={pending} onChange={event => setStyle(event.target.value as ImageStyle)}>
            {Object.entries(imageStyles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
          <label className={styles.field}>商品构图<select value={layout} disabled={pending} onChange={event => setLayout(event.target.value as ImageLayout)}>
            {Object.entries(imageLayouts).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        </div>
        {parent ? <MediaModelSelect use="edit" label="商品图编辑模型" value={editModel} change={setEditModel} request={request} disabled={pending} />
          : <MediaModelSelect use="image" label="商品图生成模型" value={generateModel} change={setGenerateModel} request={request} disabled={pending} />}
        <label className={styles.field}>制作要求（可选）<textarea maxLength={600} value={brief} disabled={pending} onChange={event => setBrief(event.target.value)}
          placeholder={kind === "scene" ? "例如：预留左侧字幕空间，包装颜色保持一致" : "例如：保留包装上的品牌和产品名称"} /></label>
        <p>{kind === "main" ? "方形白底画布，保留原图像素与比例。" : "竖版色板场景，保留原图主体与比例。"} {(parent ? editModel : generateModel)?.mode === "live" ? "文字要求会与参考图一起发送给选中的模型。生成后核对包装与商品外观。" : "文字要求会保存在方案里。模拟回包只演示色调和构图。"}</p>
        <CostPreview label={parent ? "本次编辑费用" : "本次生图费用"} estimate={singleEstimate} simulation={activeModel?.mode !== "live"} />
        <div className={styles.toolbar}>
          <button className={styles.primary} disabled={pending || loading || !sourceId}>{parent ? "保存为新编辑版" : "制作两版预览"}</button>
          {parent && <button type="button" disabled={pending} onClick={() => setParent(undefined)}>取消编辑现有版本</button>}
        </div>
      </form>
      {pending && <p role="status">正在处理图片…</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {message && <p className={styles.feedback} role="status">{message}</p>}
    </section>

    {videoRefs && <section ref={videoSelection} className={styles.panel} aria-label="确认视频参考图">
      <h2>确认视频参考图</h2>
      <div className={styles.grid}>
        {(["main", "scene"] as const).map(key => {
          const items = key === "main" ? originals : assets.filter(item => item.skuId === sku && item.role === "scene");
          return <div key={key}>
            <label className={styles.field}>{key === "main" ? "视频商品图" : "视频场景图"}
              <select value={videoRefs[key]} onChange={event => setVideoRefs({ ...videoRefs, [key]: event.target.value })}>
                {key === "scene" && <option value="">不使用场景图</option>}
                {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            {videoRefs[key] && <Image src={`${media}?asset=${videoRefs[key]}`} alt={key === "main" ? "所选商品图" : "所选场景图"}
              width={144} height={144} unoptimized />}
          </div>;
        })}
      </div>
      <div className={styles.toolbar}>
        <button type="button" onClick={() => setVideoRefs(undefined)}>返回选版</button>
        <button type="button" className={styles.primary} disabled={!videoRefs.main}
          onClick={() => onVideo(sku, [videoRefs.main, videoRefs.scene].filter(Boolean))}>确认素材并新建视频</button>
      </div>
    </section>}
    {visible.length > 0 && version && <section className={styles.panel}>
      <h2>选版与审核</h2>
      {version.modelChoice && <p>{version.modelChoice.model} · {version.modelChoice.mode === "fixture" ? "模拟回包" : "真实 API"}</p>}
      <div className={styles.imageVersions} role="group" aria-label="图片版本">
        {visible.map((item, index) => <ResultPreviewButton key={item.id} number={visible.length - index}
          src={imageUrl(item.id)} selected={item.id === version.id} disabled={pending}
          caption={`版本 ${visible.length - index} · ${imageLayouts[item.layout]}`}
          status={item.assetId ? "已入库" : status[item.review]}
          onPreview={() => { select(item.id); setPreviewId(item.id); }} />)}
      </div>
      {previewOpen && createPortal(
        <div className={styles.imageLightbox}>
          <LightboxInner src={imageUrl(previewId)} imageId={previewId} onClose={() => setPreviewId("")}
            showNav={visible.length > 1} currentIndex={previewIndex} total={visible.length}
            onPrev={() => movePreview(-1)} onNext={() => movePreview(1)} />
        </div>, document.body)}
      <div className={styles.grid}>
        <figure className={styles.imageProof}><Image src={`${media}?asset=${version.sourceId}`} alt="原始商品图" width={480} height={480} unoptimized /><figcaption>原始商品图</figcaption></figure>
        <figure className={styles.imageProof}><Image src={`${media}?imageVersion=${version.id}`} alt="选中的商品图" width={480} height={480} unoptimized /><figcaption>{imageKinds[version.kind]} · {version.assetId ? "已入库" : status[version.review]}</figcaption></figure>
      </div>
      {version.kind === "main" && <MainImageBackgroundCheck key={version.id} versionId={version.id} pending={pending} purify={purify} />}
      {finalSlot && <FinalSelectionButton selected={isFinal} task={{ id: version.id, status: pending ? "running" : "done" }}
        slotKey={finalSlot} imageId={version.id} onFinalChange={(_slotKey, id) => void operate(async () => {
          setFinals(await request<Record<string, string>>({ action: "select-product-image-final", skuId: sku, id: version.id, selected: Boolean(id) }));
          setMessage(id ? "已选为此图片位的定稿。" : "已取消此版本定稿。");
        })} />}
      {version.note && <p>审核备注　{version.note}</p>}
      <div className={styles.toolbar}>
        <button disabled={pending} onClick={() => {
          setParent(version); setPlanSlot(version.planSlot ?? undefined); setSource(version.sourceId); setStyle(version.style); setLayout(version.layout === "close" ? "standard" : "close");
          setBrief(version.brief); form.current?.scrollIntoView({ block: "start", behavior: "smooth" }); setMessage("已载入该版本的方案。可修改构图或色调，再保存为新版本。");
        }}>编辑此版本</button>
        {version.assetId && <><button disabled={pending} onClick={() => onLibrary(sku)}>在素材库查看</button>
          <button className={styles.primary} disabled={pending} onClick={useForVideo}>带入视频项目</button></>}
      </div>
      {!version.assetId && <div className={styles.stack}>
        {version.review !== "approved" && <>
          <label className={styles.inlineField}><input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} /> 已对照原图核对商品外观、比例和包装</label>
          <label className={styles.field}>图片审核备注<textarea maxLength={500} value={note} onChange={event => setNote(event.target.value)} placeholder="退回时请填写原因" /></label>
          <div className={styles.toolbar}><button disabled={pending || !checked} onClick={() => review("approved")}>通过图片审核</button>
            <button disabled={pending || !note.trim()} onClick={() => review("rejected")}>退回图片</button></div>
        </>}
        {version.review === "approved" && <div><button className={styles.primary} disabled={pending || Boolean(version.planSlot && !isFinal)} onClick={save}>保存回素材库</button></div>}
      </div>}
      {version.planSlot && !version.assetId && !isFinal && <p>策划图片先选为定稿，再审核并入库。</p>}
      <details><summary>查看图片方案</summary><pre>{version.prompt}</pre></details>
    </section>}
  </div>;
}
