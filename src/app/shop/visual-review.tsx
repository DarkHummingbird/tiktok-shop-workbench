"use client";

import { CostPreview } from "./cost-preview";
import { textEstimate } from "@/lib/commerce/cost-estimate";
import { useConfirmMedia, MediaModelSelect } from "./media-model-select";
import type { MediaChoice } from "@/lib/commerce/media-catalog";
import { useState } from "react";
import type { Asset } from "@/lib/commerce/compiler";
import type { Job } from "@/lib/commerce/store";
import type { analyzeCompetitor, checkProductFidelity, inspectProductImage } from "@/lib/commerce/visual-analysis";
import styles from "./workbench.module.css";

type Action = <T>(body: object) => Promise<T>;
type ConfiguredAction = <T>(body?: object, query?: string) => Promise<T>;

function useAnalysis<T>(request: Action) {
  const [data, setData] = useState<T>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(body: object) {
    setBusy(true);
    setError("");
    setData(undefined);
    try {
      const result = await request<T>(body);
      setData(result);
      return result;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "分析失败");
    } finally {
      setBusy(false);
    }
  }
  return { data, busy, error, run };
}

function ColorSamples({ items }: { items: { hex: string; percent: number }[] }) {
  return <div className={styles.actions}>{items.map(item => <span key={item.hex} className={styles.swatch}>
    <i style={{ background: item.hex }} />{item.hex} · {item.percent}%
  </span>)}</div>;
}

export function ProductImageReview({ assets, request, apply }: { assets: Asset[]; request: ConfiguredAction; apply: (text: string) => void }) {
  const confirmMedia = useConfirmMedia();
  const [model, setModel] = useState<MediaChoice>();
  const [id, setId] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { data, busy, error, run } = useAnalysis<Awaited<ReturnType<typeof inspectProductImage>> & { modelChoice?: MediaChoice }>(request);
  const assetId = id || assets[0]?.id;
  const estimate = model && textEstimate(model.provider, model.model, "观察商品原图并提取四项可核对的字段，输出 JSON", 1000, undefined, 1);
  return <details><summary>商品图识别与人工确认</summary>
    <div className={styles.stack}>
      <label className={styles.field}>识别商品原图<select aria-label="识别商品原图" value={assetId ?? ""} disabled={busy}
        onChange={event => { setId(event.target.value); setNotes({}); }}>
        {assets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select></label>
      <MediaModelSelect use="vision" label="商品图识别模型" value={model} change={setModel} disabled={busy} request={request} />
      <button type="button" disabled={busy || !assetId} onClick={() => void (async () => {
        if (!await confirmMedia({ choice: model, estimate })) return;
        setNotes({});
        void run({ action: "recognize-product-image", id: assetId, modelChoice: model, confirmed: true }).then(result => {
          if (result) setNotes(Object.fromEntries(result.semantic.map(item => [item.label, item.value])));
        });
      })()}>{busy ? "读取中…" : "识别这张商品图"}</button>
      <CostPreview label="本次识别费用" estimate={estimate} simulation={model?.mode !== "live"} />
      {error && <p role="alert">{error}</p>}
      {data?.assetId === assetId && data && <>
        <Still src={`/api/shop?asset=${assetId}`} alt="识别用商品原图" />
        <p>本地检测 · {data.width} × {data.height} 像素 · 全图主色含背景</p>
        <ColorSamples items={data.palette} />
        <p>{data.modelChoice ? `${data.modelChoice.model} · ${data.modelChoice.mode === "fixture" ? "模拟回包" : "API 识别候选"}` : "模拟语义识别"}。对照原图核对，保留你确认的内容。</p>
        {data.semantic.map(item => <label className={styles.field} key={item.label}>{item.label}
          <input value={notes[item.label] ?? ""} maxLength={180} placeholder="待人工确认"
            onChange={event => setNotes({ ...notes, [item.label]: event.target.value })} />
        </label>)}
        <button type="button" disabled={!Object.values(notes).some(value => value.trim())} onClick={() => {
          apply(data.semantic.flatMap(item => notes[item.label]?.trim() ? [`${item.label}：${notes[item.label].trim()}`] : []).join("\n"));
          setNotes({});
        }}>带入已确认的商品事实</button>
      </>}
    </div>
  </details>;
}

export function CompetitorReview({ assetId, request, onCuts, onSeek }: {
  assetId: string; request: Action; onCuts: (cuts: number[]) => void; onSeek: (time: number) => void;
}) {
  const { data, busy, error, run } = useAnalysis<Awaited<ReturnType<typeof analyzeCompetitor>>>(request);
  return <div className={styles.stack}>
    <button disabled={busy} onClick={() => void run({ action: "analyze-competitor", id: assetId }).then(result => {
      if (result) onCuts(result.cuts);
    })}>{busy ? "本地拆解中…" : "拆解竞品视频"}</button>
    {error && <p role="alert">{error}</p>}
    {data && <>
      <p>本地检测 · {data.cuts.length} 个候选切点 · {data.duration.toFixed(2)} 秒。分段已带入参考复刻。</p>
      <p>营销角色为按位置给出的模拟提示。实际钩子、卖点和台词请看片核对。</p>
      <div className={styles.visualGrid}>{data.shots.map((shot,index) => <article className={styles.job} key={shot.start}>
        <button type="button" onClick={() => onSeek(shot.time)}>镜头 {index+1} · {shot.start.toFixed(2)}–{shot.end.toFixed(2)} 秒</button>
        <Still src={shot.image} alt={`竞品镜头 ${index+1} 抽帧`} />
        <p>画面变化 {shot.change}% · 模拟：{shot.mockRole}</p>
        <ColorSamples items={shot.palette} />
      </article>)}</div>
    </>}
  </div>;
}

export function FidelityReview({ job, request }: { job: Job; request: Action }) {
  const [ref, setRef] = useState("");
  const { data, busy, error, run } = useAnalysis<Awaited<ReturnType<typeof checkProductFidelity>>>(request);
  const refs = job.snapshot.bindings.filter(asset => asset.role === "product" && asset.skuId === job.snapshot.dossier.id);
  return <details><summary>成片商品保真检查</summary>
    <div className={styles.stack}>
      <label className={styles.field}>保真对照原图<select aria-label="保真对照原图" disabled={busy} value={ref}
        onChange={event => setRef(event.target.value)}>
        <option value="">匹配成片快照中的前五张原图</option>
        {refs.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select></label>
      <button disabled={busy} onClick={() => void run({ action: "product-fidelity", id: job.id, refId: ref })}>
        {busy ? "正在抽帧…" : "抽帧检查商品保真"}</button>
      <p>本地指标比较全帧像素，构图、背景和光线都会影响结果。商品身份、变形和包装文字须人工确认。</p>
      {error && <p role="alert">{error}</p>}
      {data && <>
        <p>模拟语义核对项 · {data.semantic.join("、")}。请对照下方原图和成片帧。</p>
        <div className={styles.visualGrid}>{data.frames.map(frame => <article className={styles.job} key={frame.time}>
          <h3>镜头 {frame.shot} · {frame.time.toFixed(2)} 秒</h3>
          <div className={styles.evidencePair}>
            <Still src={frame.image} alt="成片抽帧" />
            {frame.nearest && <Still src={`/api/shop?asset=${frame.nearest.id}`} alt="最接近的商品原图" />}
          </div>
          <p>{frame.flag === "difference" ? "像素差异较大，优先复核" : frame.flag === "similar" ? "像素较接近，仍需复核" : "缺少原图对照"}</p>
          {frame.nearest && <p>{frame.nearest.name} · 全帧相似度 {frame.nearest.score}%</p>}
        </article>)}</div>
      </>}
    </div>
  </details>;
}

/* eslint-disable-next-line @next/next/no-img-element -- bounded local media and transient JPEG evidence */
function Still({ src, alt }: { src: string; alt: string }) { return <img className={styles.evidenceImage} src={src} alt={alt} />; }
