"use client";

import { CameraMenu } from "./clip-controls";
import { CostPreview } from "./cost-preview";
import { cny, imageEstimate, videoEstimate, summarizeGenerationCosts } from "@/lib/commerce/cost-estimate";
import { MediaModelSelect } from "./media-model-select";
import { defaultVideoResolution, mediaModels, videoCapability, type MediaChoice, type ShopVideoTask, type VideoGenerationSpec, type VideoResolution } from "@/lib/commerce/media-catalog";
import { useEffect, useState } from "react";
import { AtlasShotCards } from "@/lib/vendor/atlas-marketing-studio/shot-cards";
import { studioClip } from "@/lib/commerce/timeline";
import { Film, Play, RotateCcw, Save } from "lucide-react";
import { shotIssues } from "@/lib/commerce/shot-check";
import { hasCastPhotos, shotPrompts } from "@/lib/commerce/shot-prompts";
import type { Asset, Dossier } from "@/lib/commerce/compiler";
import { isClipAsset, roles } from "@/lib/commerce/compiler";
import type { Production, Shot } from "@/lib/commerce/storyboard";
import { motions, palettes, studioShot, studioSteps, voices, type CastLook, type StageOutput, type StudioConfig, type StudioProgress, type StudioShot, type StudioStep } from "@/lib/commerce/studio";
import styles from "./workbench.module.css";

import type { TimelineState } from "@/lib/commerce/timeline";

type Props = {
  reviewField?: {shotId:string; field:string};
  step: StudioStep; setStep: (step:StudioStep) => void;
  dossier?: Dossier;
  timeline: TimelineState;
  request: <T>(body?: object, query?: string) => Promise<T>;
  attachTask: (taskId: string, remoteId: string) => void;
  mediaTasks: ShopVideoTask[]; pollTask: (id: string) => void;
  draft: Production; shot: Shot; assets: Asset[]; progress: StudioProgress;
  dirty: boolean; busy: boolean; selectShot: (id: string) => void;
  editSceneShot: (shot: Shot) => void; runShot: (id: string, redo: boolean, frameModel?: MediaChoice, videoModel?: MediaChoice, videoSpec?: VideoGenerationSpec) => void;
  edit: (config: StudioConfig) => void; save: () => void;
  run: (step: StudioStep, shotId?: string, modelChoice?: MediaChoice) => void; runRemaining: () => void; selectVersion: (id: string) => void;
};

export function StudioPanel({ reviewField, step, setStep, dossier, timeline, draft, shot, assets, progress, dirty, busy, selectShot, editSceneShot, runShot, edit, save, run, runRemaining, selectVersion, request, mediaTasks, pollTask, attachTask }: Props) {
  const [frameModel, setFrameModel] = useState<MediaChoice>();
  const [videoModel, setVideoModel] = useState<MediaChoice>();
  const [videoResolution, setVideoResolution] = useState<VideoResolution>("720p");
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    if (!reviewField || reviewField.shotId !== shot.id) return;
    const options = document.getElementById("shop-studio-options") as HTMLDetailsElement | null;
    if (options) options.open = true;
    const target = reviewField.field;
    const id = requestAnimationFrame(() => document.getElementById("shop-field-" + target)?.focus());
    return () => cancelAnimationFrame(id);
  }, [reviewField,shot.id]);
  const capability = videoModel && videoCapability(videoModel);
  const resolution = videoModel && capability?.resolutions.includes(videoResolution) ? videoResolution : videoModel ? defaultVideoResolution(videoModel) : videoResolution;
  const videoSpec = (seconds: number): VideoGenerationSpec => ({ seconds, resolution });
  const config = draft.studio!;
  const checks = draft.shots.map(item => dossier ? shotIssues(draft, item, dossier) : []);
  const currentIssues = checks[draft.shots.indexOf(shot)] ?? [];
  const firstBlocked = checks.findIndex(items => items.length);
  const completeCast = hasCastPhotos(draft);
  const shotConfig = studioShot(draft, shot);
  const outputs = progress.shots[shot.id] ?? {};
  const output = step === "cast" ? progress.cast : outputs[step];
  const count = draft.shots.filter(item => progress.shots[item.id]?.sync).length;
  const presenterRefs = assets.filter(asset => asset.role === "presenter");
  const frameRefs = assets.filter(asset => asset.role !== "voiceover" && asset.role !== "pacing");
  function plannedCosts(item: Shot) {
    const current = progress.shots[item.id];
    const parts = [];
    if (!item.handoff?.useTail && frameModel && (dirty || !current?.frame || current.motion)) {
      parts.push({ choice: frameModel, estimate: imageEstimate(frameModel, 1, studioShot(draft, item).frame.cast && completeCast ? 2 : 1, 1080, 1920) });
    }
    if (videoModel) parts.push({ choice: videoModel, estimate: videoEstimate(videoModel, videoSpec(item.seconds)) });
    return parts;
  }
  const projectEstimate = summarizeGenerationCosts(draft.shots.flatMap(plannedCosts));
  const blocked = new Set(mediaTasks.filter(task => ["submitting","queued","running","unknown"].includes(task.status)).map(task => task.shotId));
  const missing = draft.shots.filter(item => !timeline[item.id]?.selected && !progress.shots[item.id]?.motion && !blocked.has(item.id));
  const remaining = summarizeGenerationCosts(missing.flatMap(plannedCosts));

  const product = assets.find(asset => asset.role === "product");
  const alternate = assets.find(asset => asset.role === "scene") ?? assets.find(asset => asset.role === "presenter");
  const characters = config.cast.map((role, index) => ({ key: String(index), name: role.name }));
  const path = (step: StudioStep, token?: string) => token ? `/api/shop?draft=${draft.id}&studio=${token}&step=${step}` : undefined;

  function editCard(index: number, field: "scene" | "action" | "dialogue" | "dialogueB", value: string) {
    const target = draft.shots[index];
    const spec = { ...studioShot(draft, target) };
    if (field === "scene") spec.frame = { ...spec.frame, notes: value };
    if (field === "action") spec.motion = { ...spec.motion, notes: value };
    if (field === "dialogue") spec.voice = { ...spec.voice, lineA: value };
    if (field === "dialogueB") spec.voice = { ...spec.voice, lineB: value };
    edit({ ...config, shots: { ...config.shots, [target.id]: { ...spec } } });
  }

  function setCardProduct(index: number, enabled: boolean) {
    const target = draft.shots[index];
    const ref = enabled ? product : alternate;
    if (!ref) return;
    const spec = studioShot(draft, target);
    edit({ ...config, shots: { ...config.shots, [target.id]: { ...spec, frame: { ...spec.frame, ref: ref.id } } } });
  }

  function setCast(index: number, update: Partial<CastLook>) {
    edit({ ...config, cast: config.cast.map((look, i) => i === index ? { ...look, ...update } : look) });
  }
  function updateShot(next: Partial<StudioShot>) {
    edit({ ...config, shots: { ...config.shots, [shot.id]: { ...shotConfig, ...next } } });
  }
  const frameChoice = shot.handoff?.useTail ? undefined : frameModel;
  const allowed = step === "frame" ? shot.handoff?.useTail || !shotConfig.frame.cast || Boolean(progress.cast)
    : step === "motion" ? Boolean(outputs.frame)
    : step === "sync" ? Boolean(outputs.motion && outputs.voice) : true;
  const label = studioSteps[step].label;

  return <div className={styles.stack}>
    <div className={styles.cutHeader}>
      <h3>逐镜制作 · 已出视频 {draft.shots.filter(item => studioClip(progress.shots[item.id])).length}/{draft.shots.length}</h3>
      <div className={styles.actions} role="group" aria-label="逐镜制作范围">
        {draft.shots.map((item, index) => <button type="button" key={item.id} aria-pressed={!showAll && item.id === shot.id}
          aria-label={`镜头 ${index + 1}`} onClick={() => { setShowAll(false); selectShot(item.id); }}>
          镜头 {index + 1}{!dirty && (progress.shots[item.id]?.sync ? " · 已配音" : progress.shots[item.id]?.motion ? " · 已出视频" : progress.shots[item.id]?.frame ? " · 已出首帧" : "")}
        </button>)}
        <button type="button" aria-pressed={showAll} onClick={() => setShowAll(true)}>全部镜头</button>
      </div>
    </div>
    <div className={styles.toolbar}>
      <span>{dirty ? "有未保存的制作设置" : `已完成口型 ${count}/${draft.shots.length} 镜`}</span>
      {(dirty || count < draft.shots.length) && <button type="button" className={styles.primary} disabled={busy || firstBlocked >= 0} onClick={runRemaining}>补齐所有模拟预览</button>}
    </div>
    <section aria-label="逐镜制作" className={styles.atlasCards}>
      <div className={styles.modelPair}>
      <MediaModelSelect trial grouped use="edit" label="首帧图片模型" value={frameModel} change={setFrameModel} request={request} disabled={busy} />
      <MediaModelSelect trial grouped use="video" label="逐镜视频模型" value={videoModel} change={next => {
        setVideoModel(next);
        if (next) setVideoResolution(defaultVideoResolution(next));
      }} request={request} disabled={busy} />
      </div>
      <p className={styles.modelNote}>未配置媒体平台时可用预设试算，配置后仅显示已选型号。模拟生成不上传素材、不计费，画面与配音仅示意。</p>
      {outputs.frame?.modelChoice && !dirty && <p>当前镜头首帧 · {outputs.frame.modelChoice.model} · {outputs.frame.modelChoice.mode === "fixture" ? "模拟回包" : "真实 API"}</p>}
      {videoModel && capability && <label className={styles.field}>视频清晰度
        <select aria-label="视频清晰度" disabled={busy} value={resolution} onChange={event => setVideoResolution(event.target.value as VideoResolution)}>
          {capability.resolutions.map(item => <option key={item} value={item}>{item}{item === "4K" ? "（2160×3840）" : ""}</option>)}
        </select>
      </label>}
      {videoModel && capability && <p>当前模型支持 {capability.resolutions.join("、")}；本镜可剪 1–{capability.maxSeconds} 秒，厂商最短生成 {capability.minSeconds} 秒。</p>}
      {projectEstimate && <div className={styles.flowHint}>
        {remaining && missing.length < draft.shots.length && <CostPreview label={`待补 ${missing.length} 镜试算`} {...remaining} />}
        {!missing.length && <p>没有需要新增生成的镜头。请核对已有选版、视频产物或未决任务。</p>}
        {missing.length < draft.shots.length && <p>待补试算排除已有选版、有视频产物和任务未决的镜头，不含主动重做。</p>}
        <CostPreview label={`全部 ${draft.shots.length} 镜试算`} {...projectEstimate} />
        <p>按每镜生成一次及可能需重做的首帧计算。点击「生成本镜」只提交对应镜头。</p>
      </div>}
      {firstBlocked >= 0 && <div className={styles.callout} role="alert">
        <strong>生成前需修改 · {checks.filter(items => items.length).length} 镜</strong>
        {checks.map((issues,i) => issues.length > 0 && <div key={draft.shots[i].id}>
          <button type="button" onClick={() => { selectShot(draft.shots[i].id); setShowAll(false); }}>查看第 {i+1} 镜</button>
          {issues.map(issue => <p key={issue}>{issue}</p>)}
        </div>)}
        <small>画面指令和预期结尾在分镜页修改。仍可保存草稿、查看选版和查询原任务。</small>
      </div>}
      <AtlasShotCards canGenerate={index => !checks[index].length} activeIndex={showAll ? undefined : draft.shots.indexOf(shot)} script={{ characters, segments: draft.shots.map((item, i) => {
        const spec = studioShot(draft, item);
        return { i: i + 1, durationSec: item.seconds, cast: spec.frame.cast && !item.handoff?.useTail && (!frameModel || completeCast) ? characters.map(role => role.key) : [],
          product: assets.some(asset => asset.id === spec.frame.ref && asset.role === "product"),
          productDisabled: !alternate, scene: spec.frame.notes, action: spec.motion.notes,
          dialogue: spec.voice.lineA,
          dialogueB: draft.format === "skit" || draft.format === "drama" || spec.voice.lineB ? spec.voice.lineB : undefined };
      }) }} shots={draft.shots.map(item => {
        const frame = dirty ? undefined : progress.shots[item.id]?.frame;
        const outputs = dirty ? undefined : progress.shots[item.id];
        const video = studioClip(outputs);
        return { img: frame ? "done" : "idle", vid: video ? "done" : "idle",
          imgUrl: path("frame", frame?.token), vidUrl: path(video?.studioStep ?? "motion", video?.studioToken) };
      })} productAssets={product ? [{ url: product.id }] : []} busy={busy ? "all" : null} assetsReady={frameRefs.length > 0}
      setSegDuration={(index, seconds) => {
        const item = draft.shots[index];
        const asset = assets.find(value => value.id === item.assetId);
        const limit = asset && isClipAsset(asset.role) ? Math.max(1, Math.floor((asset.duration ?? 1) - (item.sourceStart ?? 0) + 0.001)) : 15;
        editSceneShot({ ...item, seconds: Math.min(seconds, limit) });
      }} setSegProduct={setCardProduct} editSeg={editCard}
      costPreview={index => {
        const item = draft.shots[index];
        const spec = studioShot(draft, item);
        const current = progress.shots[item.id];
        const needsFrame = !item.handoff?.useTail && (dirty || !current?.frame || Boolean(current.motion && (frameModel || !videoModel)));
        const plan = dossier && assets.some(asset => asset.id === spec.frame.ref)
          ? shotPrompts(draft, item, dossier, assets, videoModel, Boolean(frameModel)) : undefined;
        return <>
          {plan && <details>
            <summary>查看生成指令与素材用途</summary>
            {!item.handoff?.useTail && <><p>首帧参考 · {plan.source.name}{plan.useCast && " + 角色定妆"}。视频仅接收本镜首帧，配音另做。</p>
            <strong>{needsFrame ? "首帧指令" : "重做首帧时使用"}</strong>
            <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{plan.image}</p></>}
            <strong>视频指令</strong>
            <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{plan.video}</p>
            <small>模拟画面只演示构图和运镜。模型提交以确认框为准。</small>
          </details>}
          {mediaTasks.some(task => task.shotId === item.id && ["queued", "running", "submitting", "unknown"].includes(task.status))
            && <p className={styles.sample}>本镜已有未完成的任务。请先在下方核对原任务，避免重复提交。</p>}
          {needsFrame && frameModel && spec.frame.cast && !completeCast &&
            <p>定妆图中有模拟人物，首帧模型仅接收画面参考。如需固定人物，请在「分步制作与配音、口型设置」中补齐人物图。</p>}
          {needsFrame && <CostPreview label="本镜首帧费用" estimate={frameModel && imageEstimate(frameModel, 1, spec.frame.cast && completeCast ? 2 : 1, 1080, 1920)} simulation={frameModel?.mode !== "live"} />}
          {item.handoff?.useTail ? <p>首帧采用上镜选版的尾帧 · 不调用图片模型</p>
            : !needsFrame && <p>沿用已有首帧 · 不重复计费</p>}
          <CostPreview label="本镜视频费用" estimate={videoModel && videoEstimate(videoModel, videoSpec(item.seconds))} simulation={videoModel?.mode !== "live"} />
        </>;
      }}
      selectShotVersion={index => selectVersion(draft.shots[index].id)}
      genOneShot={index => { const item = draft.shots[index]; runShot(item.id, Boolean(!dirty && progress.shots[item.id]?.motion), item.handoff?.useTail ? undefined : frameModel, videoModel, videoModel ? videoSpec(item.seconds) : undefined); }} />
    </section>
    <VideoTasks {...{ draft, mediaTasks, pollTask, attachTask, dirty, busy }} />
    <details id="shop-studio-options" className={styles.studioOptions}>
      <summary>分步制作与配音、口型设置 · 当前第 {draft.shots.indexOf(shot) + 1} 镜</summary>
    <div className={styles.timeline} role="group" aria-label="模拟制作步骤">
      {(Object.keys(studioSteps) as StudioStep[]).map(key => <button key={key} type="button" aria-pressed={step === key} onClick={() => setStep(key)}>
        {studioSteps[key].label}{!dirty && (key === "cast" ? progress.cast : outputs[key]) ? " ✓" : ""}
      </button>)}
    </div>
    {step !== "cast" && showAll && <label className={styles.field}>当前调整的镜头
      <select value={shot.id} onChange={event => selectShot(event.target.value)}>
        {draft.shots.map((item, index) => <option key={item.id} value={item.id}>镜头 {index+1}</option>)}
      </select>
    </label>}
    <div className={styles.grid}>
      <div className={styles.stack}>
        {step === "cast" && config.cast.map((look, index) => <div key={index} className={styles.stack}>
          <h3>角色 {index + 1}</h3>
          <div className={styles.form}>
            <label className={styles.field}>角色 {index + 1} 名称<input maxLength={80} value={look.name}
              onChange={event => setCast(index, { name: event.target.value })} /></label>
            <label className={styles.field}>角色 {index + 1} 色板<select value={look.palette}
              onChange={event => setCast(index, { palette: event.target.value as keyof typeof palettes })}>
              <option value="fern">苔绿</option><option value="teal">海蓝</option><option value="clay">陶红</option><option value="slate">岩紫</option>
            </select></label>
            <label className={styles.field}>角色 {index + 1} 人物参考<select value={look.ref}
              onChange={event => setCast(index, { ref: event.target.value })}>
              <option value="">使用示意角色</option>{presenterRefs.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
            </select></label>
            <label className={styles.field}>角色 {index + 1} 外观与服装备注<textarea maxLength={500}
              value={look.notes} onChange={event => setCast(index, { notes: event.target.value })} /></label>
          </div>
        </div>)}
        {step === "frame" && shot.handoff?.useTail && <p>首帧直接取自上镜选版的最后一帧。要重新构图，请在剪辑页解除关联或切换机位。</p>}
        {step === "frame" && !shot.handoff?.useTail && <>
          <label className={styles.field}>首帧参考<select value={shotConfig.frame.ref} onChange={event => updateShot({
            frame: { ...shotConfig.frame, ref: event.target.value },
          })}>{frameRefs.map(asset => <option key={asset.id} value={asset.id}>{roles[asset.role]} · {asset.name}</option>)}</select></label>
          <label className={styles.field}>首帧构图<select value={shotConfig.frame.framing} onChange={event => updateShot({
            frame: { ...shotConfig.frame, framing: event.target.value as Shot["framing"] },
          })}><option value="fit">完整保留</option><option value="crop">{shotConfig.frame.ref === shot.assetId && shot.crop ? "沿用分镜裁切" : "居中裁切"}</option><option value="blur">模糊背景</option></select></label>
          <label className={styles.inlineField}><input type="checkbox" checked={shotConfig.frame.cast} onChange={event => updateShot({
            frame: { ...shotConfig.frame, cast: event.target.checked },
          })} /> 合入角色定妆参考</label>
          <label className={styles.field}>首帧备注<textarea id="shop-field-首帧" value={shotConfig.frame.notes} maxLength={600}
            onChange={event => updateShot({ frame: { ...shotConfig.frame, notes: event.target.value } })} /></label>
        </>}
        {step === "motion" && <>
          <label className={styles.field}>运镜<select value={shotConfig.motion.auto ? "auto" : shotConfig.motion.move} onChange={event => updateShot({
            motion: { ...shotConfig.motion, auto: event.target.value === "auto", move: event.target.value === "auto" ? shotConfig.motion.move : event.target.value as keyof typeof motions },
          })}><option value="auto">跟随分镜{shotConfig.motion.auto ? " · "+motions[shotConfig.motion.move] : ""}</option>{Object.entries(motions).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
          <CameraMenu key={shot.id} notes={shotConfig.motion.notes} fallback={shot.direction}
            apply={notes => updateShot({ motion: { ...shotConfig.motion, notes } })} />
          <label className={styles.field}>动作与运镜备注<textarea id="shop-field-运镜" value={shotConfig.motion.notes} maxLength={600}
            onChange={event => updateShot({ motion: { ...shotConfig.motion, notes: event.target.value } })} /></label>
          <p>沿用分镜的 {shot.seconds} 秒时长。</p>
        </>}
        {step === "voice" && <>
          {(["lineA", "lineB"] as const).map((key, index) => <label className={styles.field} key={key}>
            {index === 0 ? "模拟配音台词 A" : "模拟配音台词 B"}
            {config.cast[index] && <strong>{config.cast[index].name}</strong>}
            <textarea id={"shop-field-配音 " + (index ? "B" : "A")} value={shotConfig.voice[key]} maxLength={index === 0 ? 1400 : 600}
              onChange={event => updateShot({ voice: { ...shotConfig.voice, [key]: event.target.value } })} />
          </label>)}
          <label className={styles.field}>模拟声音<select value={shotConfig.voice.tone} onChange={event => updateShot({
            voice: { ...shotConfig.voice, tone: event.target.value as keyof typeof voices },
          })}>{Object.entries(voices).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
          <label className={styles.field}>节拍速度（{shotConfig.voice.speed.toFixed(1)}×）<input aria-label="节拍速度" type="range"
            min={0.6} max={1.6} step={0.1} value={shotConfig.voice.speed} onChange={event => updateShot({
              voice: { ...shotConfig.voice, speed: Number(event.target.value) },
            })} /></label>
        </>}
        {step === "sync" && <>
          <label className={styles.field}>嘴形偏移（{shotConfig.sync.offset.toFixed(2)} 秒）<input aria-label="嘴形偏移" type="range"
            min={-0.5} max={0.5} step={0.05} value={shotConfig.sync.offset} onChange={event => updateShot({
              sync: { ...shotConfig.sync, offset: Number(event.target.value) },
            })} /></label>
          <label className={styles.field}>嘴形幅度<select value={shotConfig.sync.strength} onChange={event => updateShot({
            sync: { ...shotConfig.sync, strength: event.target.value as StudioShot["sync"]["strength"] },
          })}><option value="clear">明显</option><option value="subtle">轻微</option></select></label>
          <label className={styles.field}>示意头像位置<select value={shotConfig.sync.anchor} onChange={event => updateShot({
            sync: { ...shotConfig.sync, anchor: event.target.value as StudioShot["sync"]["anchor"] },
          })}><option value="right">右下</option><option value="left">左下</option></select></label>
          <p>正值让嘴形稍晚，负值让嘴形提前。试听与字幕沿用本镜配音节奏。</p>
        </>}
        {step === "frame" && !shot.handoff?.useTail && <CostPreview label="本次首帧费用" estimate={frameModel && imageEstimate(frameModel, 1, shotConfig.frame.cast && completeCast ? 2 : 1, 1080, 1920)} simulation={frameModel?.mode !== "live"} />}
        {step === "motion" && <CostPreview label="本次视频费用" estimate={videoModel && videoEstimate(videoModel, videoSpec(shot.seconds))} simulation={videoModel?.mode !== "live"} />}
        {!allowed && <p className={styles.callout}>{step === "frame" ? "先模拟角色定妆。" : step === "motion" ? "先模拟本镜首帧。" : "先模拟本镜视频和配音。"}</p>}
        <div className={styles.actions}>
          <button type="button" disabled={busy || !dirty} onClick={save}><Save size={15} /> 保存制作设置</button>
          <button type="button" className={styles.primary} disabled={busy || !allowed || (step === "frame" || step === "motion") && Boolean(currentIssues.length)} onClick={() => {
            if (step === "motion" && videoModel) runShot(shot.id, false, frameChoice, videoModel, videoSpec(shot.seconds));
            else run(step, step === "cast" ? undefined : shot.id, step === "frame" ? frameChoice : undefined);
          }}>
            {output ? <RotateCcw size={15} /> : <Play size={15} />}{step === "frame" && shot.handoff?.useTail ? "取用上镜尾帧" : step === "motion" && videoModel ? "提交本镜视频任务" : (step === "frame" && frameModel?.mode === "live" ? `${output ? "重做" : "生成"}${label}` : (output ? `模拟重做${label}` : `模拟生成${label}`))}
          </button>
        </div>
      </div>
      <div className={styles.stack}>
        <h3>{label}预览</h3>
        {output && !dirty ? <StudioPreview draft={draft.id} step={step} output={output} /> :
          <div className={styles.emptyPreview}><Film size={24} /><p>{dirty ? "保存制作设置后可查看有效预览。" : "当前设置还没有预览。"}</p></div>}
        {step === "cast" && <ul className={styles.studioCast}>{config.cast.map((look, index) => <li key={index}>
          <strong>{look.name}</strong>{look.notes && <p>{look.notes}</p>}
        </li>)}</ul>}
      </div>
    </div>
    </details>
  </div>;
}

function StudioPreview({ draft, step, output }: { draft: string; step: StudioStep; output: StageOutput }) {
  const url = `/api/shop?draft=${draft}&studio=${output.token}&step=${step}`;
  const label = `${output.modelChoice?.mode === "live" ? "模型" : "模拟"}${studioSteps[step].label}预览`;
  if (step === "cast" || step === "frame") {
    /* eslint-disable-next-line @next/next/no-img-element -- authenticated local media with a transient revision token */
    return <img className={styles.studioImage} src={url} alt={label} />;
  }
  if (step === "voice") return <audio key={url} controls preload="metadata" aria-label={label} src={url} />;
  return <video key={url} className={styles.video} controls preload="metadata" aria-label={label} src={url} />;
}


export function VideoTasks({ draft, mediaTasks, pollTask, attachTask, dirty, busy }:
  Pick<Props, "draft" | "mediaTasks" | "pollTask" | "attachTask" | "dirty" | "busy">) {
  return <>
    {mediaTasks.length > 0 && <section className={styles.panel} aria-label="逐镜视频任务">
      <h3>逐镜视频任务</h3>
      <ul>{mediaTasks.map(task => {
        const index = draft.shots.findIndex(item => item.id === task.shotId);
        const labels = { queued: "待查询", running: "处理中", ready: "已取回", failed: "失败",
          submitting: "正在提交", unknown: "提交结果未知", obsolete: "旧镜头任务" };
        return <li key={task.id} className={styles.recentRow}>
          <div><strong>{index >= 0 ? `镜头 ${index + 1}` : "已移除的镜头"} · {labels[task.status]}</strong>
            {task.revision !== draft.revision && <p>来自草稿第 {task.revision} 版，取回时会核对镜头和首帧。</p>}
            <p>{mediaModels[task.provider].name} · {task.model} · {task.spec ? `${task.spec.seconds} 秒 · ${task.spec.resolution}` : "720p（旧任务）"} · {task.mode === "fixture" ? "模拟回包" : "真实 API"}</p>
            {task.submitted && <details><summary>提交记录 · 首帧 {task.submitted.references[0].id.slice(0,8)} · 请求 {task.submitted.requestSeconds} 秒</summary>
              <p style={{whiteSpace:"pre-wrap", overflowWrap:"anywhere"}}>{task.submitted.prompt}</p></details>}
            {task.estimate && <CostPreview label="提交时费用" estimate={task.estimate} simulation={task.mode === "fixture"} />}
            {task.actual && <p>按用量计算 · {task.actual.status === "pending" || task.actual.amount === undefined ? "待对账" : cny(task.actual.amount)}。{task.actual.basis}</p>}
            {task.remoteId && <p>任务号 {task.remoteId}</p>}
            {task.status === "unknown" && <form className={styles.actions} onSubmit={event => {
              event.preventDefault();
              const remote = String(new FormData(event.currentTarget).get("remote")).trim();
              if (window.confirm("已核对厂商、模型、提交时间和原镜头？将关联 " + remote + " 并查询，不会重新生成。")) attachTask(task.id, remote);
            }}>
              <p>提交于 {new Date(task.created).toLocaleString("zh-CN")}。请到厂商后台核实，勿重复生成。</p>
              <input required name="remote" aria-label="厂商原任务号" placeholder="厂商原任务号" maxLength={160} />
              <button type="submit" disabled={busy || dirty}>关联原任务</button>
            </form>}
            {task.error && <p role="status">{task.error}</p>}
          </div>
          {(task.status === "queued" || task.status === "running") && <button type="button" disabled={busy || dirty}
            onClick={() => pollTask(task.id)}>查询视频任务</button>}
        </li>;
      })}</ul>
    </section>}
  </>;
}
