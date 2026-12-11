"use client";

import { CostPreview } from "./cost-preview";
import { imageEstimate, videoEstimate, type CostEstimate } from "@/lib/commerce/cost-estimate";
import { MediaModelSelect } from "./media-model-select";
import { defaultVideoResolution, mediaModels, videoCapability, type MediaChoice, type ShopVideoTask, type VideoGenerationSpec, type VideoResolution } from "@/lib/commerce/media-catalog";
import { useState } from "react";
import { AtlasShotCards } from "@/lib/vendor/atlas-marketing-studio/shot-cards";
import { StatusChip } from "@/lib/vendor/atlas-marketing-studio/status-chip";
import { Film, ImageIcon, Play, RotateCcw, Save } from "lucide-react";
import type { Asset } from "@/lib/commerce/compiler";
import { isClipAsset, roles } from "@/lib/commerce/compiler";
import type { Production, Shot } from "@/lib/commerce/storyboard";
import { motions, palettes, studioShot, studioSteps, voices, type CastLook, type StageOutput, type StudioConfig, type StudioProgress, type StudioShot, type StudioStep } from "@/lib/commerce/studio";
import styles from "./workbench.module.css";

type Props = {
  request: <T>(body?: object, query?: string) => Promise<T>;
  mediaTasks: ShopVideoTask[]; pollTask: (id: string) => void;
  draft: Production; shot: Shot; assets: Asset[]; progress: StudioProgress;
  dirty: boolean; busy: boolean; selectShot: (id: string) => void;
  editSceneShot: (shot: Shot) => void; runShot: (id: string, redo: boolean, frameModel?: MediaChoice, videoModel?: MediaChoice, videoSpec?: VideoGenerationSpec) => void;
  edit: (config: StudioConfig) => void; save: () => void;
  run: (step: StudioStep, shotId?: string, modelChoice?: MediaChoice) => void; runRemaining: () => void; selectVersion: (id: string) => void;
};

export function StudioPanel({ draft, shot, assets, progress, dirty, busy, selectShot, editSceneShot, runShot, edit, save, run, runRemaining, selectVersion, request, mediaTasks, pollTask }: Props) {
  const [frameModel, setFrameModel] = useState<MediaChoice>();
  const [videoModel, setVideoModel] = useState<MediaChoice>();
  const [videoResolution, setVideoResolution] = useState<VideoResolution>("720p");
  const [step, setStep] = useState<StudioStep>("cast");
  const capability = videoModel && videoCapability(videoModel);
  const resolution = videoModel && capability?.resolutions.includes(videoResolution) ? videoResolution : videoModel ? defaultVideoResolution(videoModel) : videoResolution;
  const videoSpec = (seconds: number): VideoGenerationSpec => ({ seconds, resolution });
  const config = draft.studio!;
  const shotConfig = studioShot(draft, shot);
  const outputs = progress.shots[shot.id] ?? {};
  const output = step === "cast" ? progress.cast : outputs[step];
  const count = draft.shots.filter(item => progress.shots[item.id]?.sync).length;
  const presenterRefs = assets.filter(asset => asset.role === "presenter");
  const frameRefs = assets.filter(asset => asset.role !== "voiceover" && asset.role !== "pacing");
  const projectEstimate = videoModel && (() => {
    const estimates = draft.shots.flatMap(item => {
      const current = progress.shots[item.id];
      const needsFrame = dirty || !current?.frame || Boolean(current.motion);
      const items: CostEstimate[] = [videoEstimate(videoModel, videoSpec(item.seconds))];
      if (frameModel && needsFrame) items.unshift(imageEstimate(frameModel, 1, studioShot(draft, item).frame.cast ? 2 : 1, 1080, 1920));
      return items;
    });
    const first = estimates[0];
    return {
      lower: estimates.reduce((sum, item) => sum + item.lower, 0),
      upper: estimates.reduce((sum, item) => sum + item.upper, 0),
      usd: estimates.some(item => item.usd), source: first.source, pricingDate: first.pricingDate,
      basis: `共 ${draft.shots.length} 镜，按当前模型与 ${resolution} 计算；${frameModel ? "包含本次需要重做的首帧" : "不含首帧重做"}，不含时间线外的其他版本`,
    } satisfies CostEstimate;
  })();

  const product = assets.find(asset => asset.role === "product");
  const alternate = assets.find(asset => asset.role === "scene") ?? assets.find(asset => asset.role === "presenter");
  const characters = config.cast.map((role, index) => ({ key: String(index), name: role.name }));
  const path = (step: StudioStep, token?: string) => token ? `/api/shop?draft=${draft.id}&studio=${token}&step=${step}` : undefined;

  function editCard(index: number, field: "scene" | "action" | "dialogue", value: string) {
    const target = draft.shots[index];
    const spec = { ...studioShot(draft, target) };
    if (field === "scene") spec.frame = { ...spec.frame, notes: value };
    if (field === "action") spec.motion = { ...spec.motion, notes: value };
    if (field === "dialogue") spec.voice = { ...spec.voice, lineA: value };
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
  const allowed = step === "frame" ? !shotConfig.frame.cast || Boolean(progress.cast)
    : step === "motion" ? Boolean(outputs.frame)
    : step === "sync" ? Boolean(outputs.motion && outputs.voice) : true;
  const label = studioSteps[step].label;

  return <div className={styles.stack}>
    <div><h3>镜头制作</h3><p>可选百炼或方舟制作首帧，并可选百炼、方舟或 Sand AI 制作逐镜视频。模拟回包用本地素材演示，配音和口型仍为时序示意。</p></div>
    <section aria-label="逐镜制作" className={styles.atlasCards}>
      <h3>逐镜制作</h3>
      <MediaModelSelect use="edit" label="首帧图片模型" value={frameModel} change={setFrameModel} request={request} disabled={busy} />
      {outputs.frame?.modelChoice && !dirty && <p>当前镜头首帧：{outputs.frame.modelChoice.model} · {outputs.frame.modelChoice.mode === "fixture" ? "模拟回包" : "真实 API"}</p>}
      <MediaModelSelect use="video" label="逐镜视频模型" value={videoModel} change={next => {
        setVideoModel(next);
        if (next) setVideoResolution(defaultVideoResolution(next));
      }} request={request} disabled={busy} />
      {videoModel && capability && <label className={styles.field}>视频清晰度
        <select aria-label="视频清晰度" disabled={busy} value={resolution} onChange={event => setVideoResolution(event.target.value as VideoResolution)}>
          {capability.resolutions.map(item => <option key={item} value={item}>{item}{item === "4K" ? "（2160×3840）" : ""}</option>)}
        </select>
      </label>}
      {videoModel && capability && <p>当前模型支持 {capability.resolutions.join("、")}；本镜可剪 1–{capability.maxSeconds} 秒，厂商最短生成 {capability.minSeconds} 秒。</p>}
      {projectEstimate && <CostPreview label="本次全部镜头费用" estimate={projectEstimate} simulation={videoModel?.mode !== "live"} />}
      <AtlasShotCards script={{ characters, segments: draft.shots.map((item, i) => {
        const spec = studioShot(draft, item);
        return { i: i + 1, durationSec: item.seconds, cast: spec.frame.cast ? characters.map(role => role.key) : [],
          product: assets.some(asset => asset.id === spec.frame.ref && asset.role === "product"),
          productDisabled: !alternate, scene: spec.frame.notes, action: spec.motion.notes || item.direction,
          dialogue: spec.voice.lineA };
      }) }} shots={draft.shots.map(item => {
        const frame = dirty ? undefined : progress.shots[item.id]?.frame;
        const outputs = dirty ? undefined : progress.shots[item.id];
        const videoStep = outputs?.sync ? "sync" : "motion";
        const video = outputs?.[videoStep];
        return { img: frame ? "done" : "idle", vid: video ? "done" : "idle",
          imgUrl: path("frame", frame?.token), vidUrl: path(videoStep, video?.token) };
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
        const needsFrame = dirty || !current?.frame || Boolean(current.motion);
        return <>
          {needsFrame && <CostPreview label="本镜首帧费用" estimate={frameModel && imageEstimate(frameModel, 1, spec.frame.cast ? 2 : 1, 1080, 1920)} simulation={frameModel?.mode !== "live"} />}
          <CostPreview label="本镜视频费用" estimate={videoModel && videoEstimate(videoModel, videoSpec(item.seconds))} simulation={videoModel?.mode !== "live"} />
        </>;
      }}
      selectShotVersion={index => selectVersion(draft.shots[index].id)}
      genOneShot={index => { const item = draft.shots[index]; runShot(item.id, Boolean(!dirty && progress.shots[item.id]?.motion), frameModel, videoModel, videoModel ? videoSpec(item.seconds) : undefined); }} />
    </section>
    {mediaTasks.length > 0 && <section className={styles.panel} aria-label="逐镜视频任务">
      <h3>逐镜视频任务</h3>
      <ul>{mediaTasks.map(task => {
        const index = draft.shots.findIndex(item => item.id === task.shotId);
        const labels = { queued: "待查询", running: "处理中", ready: "已取回", failed: "失败",
          submitting: "正在提交", unknown: "提交结果未知", obsolete: "旧镜头任务" };
        return <li key={task.id} className={styles.recentRow}>
          <div><strong>{index >= 0 ? `镜头 ${index + 1}` : "已移除的镜头"} · {labels[task.status]}</strong>
            <p>{mediaModels[task.provider].name} · {task.model} · {task.spec ? `${task.spec.seconds} 秒 · ${task.spec.resolution}` : "720p（旧任务）"} · {task.mode === "fixture" ? "模拟回包" : "真实 API"}</p>
            {task.estimate && <CostPreview label="提交时费用" estimate={task.estimate} simulation={task.mode === "fixture"} />}
            {task.remoteId && <p>任务号 {task.remoteId}</p>}
            {task.error && <p role="status">{task.error}</p>}
          </div>
          {(task.status === "queued" || task.status === "running") && <button type="button" disabled={busy || dirty}
            onClick={() => pollTask(task.id)}>查询视频任务</button>}
        </li>;
      })}</ul>
    </section>}
    <details className={styles.studioOptions}>
      <summary>分步制作与配音、口型设置</summary>
    <div className={styles.timeline} role="group" aria-label="模拟制作步骤">
      {(Object.keys(studioSteps) as StudioStep[]).map(key => <button key={key} type="button" aria-pressed={step === key} onClick={() => setStep(key)}>
        {studioSteps[key].label}{!dirty && (key === "cast" ? progress.cast : outputs[key]) ? " ✓" : ""}
      </button>)}
    </div>
    {step !== "cast" && <div className={styles.timeline} role="group" aria-label="制作镜头">
      {draft.shots.map((item, index) => <button key={item.id} aria-pressed={item.id === shot.id} onClick={() => selectShot(item.id)}>
        镜头 {index + 1}{!dirty && progress.shots[item.id]?.sync ? " ✓" : ""}
        <StatusChip icon={<ImageIcon size={10} />} label="首帧" s={!dirty && progress.shots[item.id]?.frame ? "done" : "idle"} />
        <StatusChip icon={<Film size={10} />} label="视频" s={!dirty && progress.shots[item.id]?.motion ? "done" : "idle"} />
      </button>)}
    </div>}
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
        {step === "frame" && <>
          <label className={styles.field}>首帧参考<select value={shotConfig.frame.ref} onChange={event => updateShot({
            frame: { ...shotConfig.frame, ref: event.target.value },
          })}>{frameRefs.map(asset => <option key={asset.id} value={asset.id}>{roles[asset.role]} · {asset.name}</option>)}</select></label>
          <label className={styles.field}>首帧构图<select value={shotConfig.frame.framing} onChange={event => updateShot({
            frame: { ...shotConfig.frame, framing: event.target.value as Shot["framing"] },
          })}><option value="fit">完整保留</option><option value="crop">居中裁切</option><option value="blur">模糊背景</option></select></label>
          <label className={styles.inlineField}><input type="checkbox" checked={shotConfig.frame.cast} onChange={event => updateShot({
            frame: { ...shotConfig.frame, cast: event.target.checked },
          })} /> 合入角色定妆参考</label>
          <label className={styles.field}>首帧备注<textarea value={shotConfig.frame.notes} maxLength={600}
            onChange={event => updateShot({ frame: { ...shotConfig.frame, notes: event.target.value } })} /></label>
        </>}
        {step === "motion" && <>
          <label className={styles.field}>模拟运镜<select value={shotConfig.motion.move} onChange={event => updateShot({
            motion: { ...shotConfig.motion, move: event.target.value as keyof typeof motions },
          })}>{Object.entries(motions).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
          <label className={styles.field}>动作与运镜备注<textarea value={shotConfig.motion.notes} maxLength={600}
            onChange={event => updateShot({ motion: { ...shotConfig.motion, notes: event.target.value } })} /></label>
          <p>沿用分镜的 {shot.seconds} 秒时长。</p>
        </>}
        {step === "voice" && <>
          {(["lineA", "lineB"] as const).map((key, index) => <label className={styles.field} key={key}>
            {index === 0 ? "模拟配音台词 A" : "模拟配音台词 B"}
            <textarea value={shotConfig.voice[key]} maxLength={index === 0 ? 1400 : 600}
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
        {step === "frame" && <CostPreview label="本次首帧费用" estimate={frameModel && imageEstimate(frameModel, 1, shotConfig.frame.cast ? 2 : 1, 1080, 1920)} simulation={frameModel?.mode !== "live"} />}
        {step === "motion" && <CostPreview label="本次视频费用" estimate={videoModel && videoEstimate(videoModel, videoSpec(shot.seconds))} simulation={videoModel?.mode !== "live"} />}
        {!allowed && <p className={styles.callout}>{step === "frame" ? "先模拟角色定妆。" : step === "motion" ? "先模拟本镜首帧。" : "先模拟本镜视频和配音。"}</p>}
        <div className={styles.actions}>
          <button type="button" disabled={busy || !dirty} onClick={save}><Save size={15} /> 保存制作设置</button>
          <button type="button" className={styles.primary} disabled={busy || !allowed} onClick={() => {
            if (step === "motion" && videoModel) runShot(shot.id, false, frameModel, videoModel, videoSpec(shot.seconds));
            else run(step, step === "cast" ? undefined : shot.id, step === "frame" ? frameModel : undefined);
          }}>
            {output ? <RotateCcw size={15} /> : <Play size={15} />}{step === "motion" && videoModel ? "提交本镜视频任务" : (step === "frame" && frameModel?.mode === "live" ? `${output ? "重做" : "生成"}${label}` : (output ? `模拟重做${label}` : `模拟生成${label}`))}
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
    <div className={styles.toolbar}>
      <span>{dirty ? "有未保存的制作设置" : `已完成口型 ${count}/${draft.shots.length} 镜`}</span>
      <button type="button" disabled={busy} onClick={runRemaining}>补齐所有模拟预览</button>
    </div>
  </div>;
}

function StudioPreview({ draft, step, output }: { draft: string; step: StudioStep; output: StageOutput }) {
  const url = `/api/shop?draft=${draft}&studio=${output.token}&step=${step}`;
  const label = `模拟${studioSteps[step].label}预览`;
  if (step === "cast" || step === "frame") {
    /* eslint-disable-next-line @next/next/no-img-element -- authenticated local media with a transient revision token */
    return <img className={styles.studioImage} src={url} alt={label} />;
  }
  if (step === "voice") return <audio key={url} controls preload="metadata" aria-label={label} src={url} />;
  return <video key={url} className={styles.video} controls preload="metadata" aria-label={label} src={url} />;
}
