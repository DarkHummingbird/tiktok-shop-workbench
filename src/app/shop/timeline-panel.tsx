"use client";

import { VisionPanel } from "./vision-panel";
import { CutInspectionPanel } from "./cut-inspection";
import { ContinuityPanel } from "./continuity-panel";
import { continuityWarning } from "@/lib/commerce/continuity";
import { CropControl, SourcePreview } from "./clip-controls";
import { useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, GripVertical, Play, RotateCcw } from "lucide-react";
import { isClipAsset, roles, type Asset } from "@/lib/commerce/compiler";
import { playbooks, type Production, type Shot } from "@/lib/commerce/storyboard";
import type { StudioProgress } from "@/lib/commerce/studio";
import { TimelinePreview } from "./timeline-preview";
import { studioClip, unselectedStudioClips, moveTimelineShot, clipSourceLabel, cutSummary, type TimelineState, type TimelineVersion } from "@/lib/commerce/timeline";
import styles from "./workbench.module.css";

type Props = {
  request: <T>(body?: object, query?: string) => Promise<T>;
  initialTarget?: string;
  operate: (task: () => Promise<void>, label: string) => Promise<void>;
  update: (next: TimelineState) => void;
  saveContinuity: (shots: Shot[]) => void;
  draft: Production; shot: Shot; assets: Asset[]; timeline: TimelineState; studio: StudioProgress;
  visible: boolean; busy: boolean; dirty: boolean;
  selectShot: (id: string) => void; reorder: (shots: Shot[], id: string) => void; saveOrder: () => void; openStudio: () => void;
  add: (shotId: string, input: object) => void; fill: (useStudio?:boolean) => void; select: (shotId: string, id?: string) => void; confirm: (shotId: string, id: string) => void; assemble: () => void;
};

export function TimelinePanel({ request, initialTarget, operate, update, saveContinuity, draft, shot, assets, timeline, studio, busy, dirty, selectShot, reorder, visible, saveOrder, openStudio, add, fill, select, confirm, assemble }: Props) {
  const staleLinks = draft.shots.filter((item,index) => {
    const previous = draft.shots[index - 1];
    return continuityWarning(previous, item, previous && timeline[previous.id]?.selected);
  });
  let elapsed = 0;
  const slots: { shot: Shot; version?: TimelineVersion; start: number; end: number }[] = [];
  for (const item of draft.shots) {
    const slot = timeline[item.id];
    const version = slot?.versions.find(version => version.id === slot.selected);
    const start = elapsed;
    elapsed += version?.seconds ?? item.seconds;
    slots.push({ shot: item, version, start, end: elapsed });
  }
  const preview = useRef<HTMLDivElement>(null);
  const activeIndex = draft.shots.findIndex(item => item.id === shot.id);
  const picked = slots.flatMap(item => item.version ? [item.version] : []);
  const done = picked.length;
  const ready = unselectedStudioClips(draft.shots, timeline, studio);
  const unselected = slots.length - done;
  const allMade = unselected > 0 && ready.length === unselected;
  const useSources = <button type="button" className={ready.length ? undefined : styles.primary}
    disabled={busy || dirty} onClick={() => fill()}>按分镜补齐未选镜头</button>;
  const silent = ready.filter(clip => !clip.keepAudio).length;
  const summary = cutSummary(picked);
  const missing = playbooks[draft.format].stages.filter((_, index) => !draft.shots.some(item => item.beat === index));
  const placeholders = picked.filter(item => item.source === "image" && item.purpose === "placeholder");
  const slot = timeline[shot.id];
  const stale = slots.filter(item => timeline[item.shot.id]?.needsReview).length;
  const dragged = useRef("");
  const [dropTarget, setDropTarget] = useState("");
  const [notice, setNotice] = useState("");
  const [undo, setUndo] = useState<{ previous: string[]; next: string[]; id: string }[]>([]);
  const last = undo.at(-1);
  const canUndo = last && last.next.length === draft.shots.length && last.next.every((id, i) => draft.shots[i].id === id);
  function move(from: string, to: string) {
    const next = moveTimelineShot(draft.shots, from, to);
    if (busy || next === draft.shots) return;
    setUndo(history => [...history.slice(-19), { previous: draft.shots.map(s => s.id), next: next.map(s => s.id), id: from }]);
    setNotice("已移到第 " + (next.findIndex(item => item.id === from) + 1) + " 镜");
    reorder(next, from);
  }
  const currentVersion = slot?.versions.find(item => item.id === slot.selected);
  return <div className={styles.stack}>
    <div className={styles.cutHeader}>
      <div>
        <h3>统一时间线 · {elapsed} 秒 · {done}/{slots.length} 镜已选版本</h3>
        {done > 0 && <p>{summary.text}</p>}
        {ready.length > 0 && <p>有 {ready.length} 镜已制作，尚未选用。{silent > 0 && `其中 ${silent} 镜为无声视频，可在创建版本时另配音。`}</p>}
        {unselected > 0 && !allMade && <p>按分镜补齐会使用原素材，图片作为静帧占位。已有选版保留。</p>}
        {staleLinks.length > 0 && <button type="button" onClick={() => selectShot(staleLinks[0].id)}>
          {staleLinks.length} 处接镜待更新，去核对</button>}
        {stale > 0 && <p role="status">{stale} 镜需要更新或确认沿用</p>}
        {missing.length > 0 && <p role="status">请回到分镜，为「{missing.join("、")}」补上镜头后再送审。</p>}
        {dirty && <p role="status">保存修改后可送审。</p>}
      </div>
      <div className={styles.actions}>
        {ready.length > 0 && <button type="button" className={styles.primary} disabled={busy || dirty} onClick={() => fill(true)}>
          选用已制作的 {ready.length} 镜
        </button>}
        {allMade ? <details>
          <summary>改用原素材</summary>
          <p>未选镜头将跳过已制作的视频，原图仅作静帧占位。已选版本保留。</p>
          {useSources}
        </details> : unselected > 0 && useSources}
        <TimelinePreview key={JSON.stringify([draft.id, picked.map(item => item.id)])}
          project={draft.id} clips={picked} visible={visible} disabled={busy || dirty || done !== slots.length}
          stale={picked.filter(item => timeline[item.shotId]?.needsReview).map(item => item.shotId)} selectShot={selectShot} />
        {placeholders.length > 0 && <button type="button" onClick={() => {
          const index = placeholders.findIndex(item => item.shotId === shot.id);
          selectShot(placeholders[(index + 1) % placeholders.length].shotId);
          requestAnimationFrame(() => preview.current?.scrollIntoView({ block: "nearest" }));
        }}>查看占位镜头（{placeholders.length}）</button>}
        {done === slots.length && <button type="button" className={styles.primary} disabled={busy || dirty || staleLinks.length > 0 || stale > 0 || missing.length > 0}
          onClick={assemble}>{summary.sample ? "合成样片并送审" : "合成时间线并送审"}</button>}
      </div>
    </div>
    {done === slots.length && !dirty && <CutInspectionPanel
      key={JSON.stringify([draft.id, draft.revision, picked.map(clip => clip.id), stale])}
      draft={draft} clips={picked} request={request} disabled={busy}
      select={id => { selectShot(id); requestAnimationFrame(() => preview.current?.scrollIntoView({ block: "center" })); }} />}
    {done === slots.length && !dirty && <VisionPanel key={draft.id} {...{ initialTarget, draft, timeline, request, operate, update }}
      clips={picked} select={id => { selectShot(id); requestAnimationFrame(() => preview.current?.scrollIntoView({ block: "center" })); }} />}
    <div className={styles.timelineStrip} role="group" aria-label="统一时间线镜头">
      {slots.map(({ shot: item, version, start, end }, index) => <button key={item.id} aria-pressed={item.id === shot.id}
        onClick={() => selectShot(item.id)} type="button" draggable={!busy} data-target={dropTarget === item.id || undefined}
        onDragStart={event => {
          dragged.current = item.id;
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", item.id);
        }}
        onDragOver={event => {
          if (!dragged.current || busy) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDropTarget(item.id);
        }}
        onDragEnd={() => { setDropTarget(""); dragged.current = ""; }}
        onDrop={event => {
          event.preventDefault();
          move(dragged.current, item.id);
          dragged.current = ""; setDropTarget("");
        }}>
        <strong><GripVertical size={14} aria-hidden />镜头 {index + 1} · {start}–{end} 秒</strong>
        <span>{version ? clipSourceLabel(version) : "未选版本"}{timeline[item.id]?.needsReview ? " · 需核对" : ""}
        {staleLinks.includes(item) && " · 接镜待更新"}</span>
      </button>)}
    </div>
    <div className={styles.actions}>
      <button type="button" aria-label="时间线前移镜头" onClick={() => move(shot.id, draft.shots[activeIndex - 1].id)} disabled={busy || activeIndex === 0}><ArrowLeft size={15} /></button>
      <button type="button" aria-label="时间线后移镜头" onClick={() => move(shot.id, draft.shots[activeIndex + 1].id)} disabled={busy || activeIndex === draft.shots.length - 1}><ArrowRight size={15} /></button>
      <span>{playbooks[draft.format].stages[shot.beat]} · 可拖动镜头调序</span>
      {canUndo && <button type="button" disabled={busy} onClick={() => {
        const byId = new Map(draft.shots.map(item => [item.id, item]));
        reorder(last.previous.map(id => byId.get(id)!), last.id);
        setUndo(history => history.slice(0, -1)); setNotice("已撤销上次调序");
      }}>撤销调序</button>}
      <span role="status">{notice}</span>
      <button type="button" disabled={busy || !dirty} onClick={saveOrder}>保存镜头顺序</button>
      <button type="button" disabled={busy || !slot?.canRollback} onClick={() => select(shot.id)}><RotateCcw size={15} /> 回退上个选用版本</button>
    </div>
    <div className={styles.grid}>
      <div ref={preview} className={styles.stack}>
        <h3>镜头 {activeIndex + 1} · 当前选用版本</h3>
        {currentVersion && <div>
          <video className={styles.video} controls preload="metadata" aria-label="当前选用版本预览"
            src={`/api/shop?draft=${draft.id}&timelineVersion=${currentVersion.id}`} />
          <p><strong>{currentVersion.title}</strong> · {clipSourceLabel(currentVersion)} · {currentVersion.seconds} 秒</p>
        </div>}
        <ContinuityPanel key={shot.id + (currentVersion?.id ?? "")} {...{draft,shot,timeline}} disabled={busy || dirty} save={saveContinuity} />
        {!currentVersion && <p className={styles.emptyPreview}>{studioClip(studio.shots[shot.id]) ? "本镜已制作，可在上方选用，或在右侧创建单独版本。" : "还未选版。可以制作新镜头，或用已有素材创建版本。"}</p>}
      </div>
      <div>
        <div className={styles.actions}>
          <button type="button" onClick={openStudio}>{studioClip(studio.shots[shot.id]) ? "查看与重做本镜" : "制作新镜头"}</button>
          <span>镜头 {activeIndex + 1} · {slot?.versions.length ?? 0} 个版本</span>
        </div>
      <details><summary>创建镜头版本</summary>
        <VersionForm key={shot.id} shot={shot} assets={assets} output={studioClip(studio.shots[shot.id])}
          busy={busy} add={input => add(shot.id, input)} />
      </details>
        {slot?.needsReview && currentVersion && <div className={styles.callout}>
          <p>当前选用版本可能早于本镜的脚本、分镜或制作设置。请重做，或在看过旧版后确认沿用。</p>
          {currentVersion.captions.length > 0 && <p>旧版字幕：{currentVersion.captions.map(cue => cue.text).join(" / ")}</p>}
          <button type="button" disabled={busy || dirty} onClick={() => confirm(shot.id, currentVersion.id)}>确认沿用旧版本</button>
        </div>}

        <ul className={styles.versionList}>{slot?.versions.map(version =>
          <li key={version.id}><div><strong>{version.title}</strong>
            {version.visionRepair && <details><summary>返工指令与来源</summary>
              <p>原版 {version.visionRepair.baseId.slice(0,8)} · 模拟候选</p><p>{version.visionRepair.prompt}</p>
            </details>}
            <p>{clipSourceLabel(version)} · {version.seconds} 秒{slot.outdated?.includes(version.id) ? " · 需核对" : ""}{version.voiceName ? ` · 配音 ${version.voiceName}` : ""}</p>
          </div>
          <button type="button" disabled={busy || version.id === slot.selected} onClick={() => select(shot.id, version.id)}>
            {version.id === slot.selected ? "已选用" : "选用此版本"}
          </button></li>)}</ul>
      </div>
    </div>
    {!!slot?.versions.length && <details><summary>并排比较</summary><CompareVersions key={shot.id} draftId={draft.id} versions={slot.versions} selected={slot.selected} /></details>}

  </div>;
}

function VersionForm({ shot, assets, output, busy, add }: {
  shot: Shot; assets: Asset[]; output: ReturnType<typeof studioClip>; busy: boolean; add: (input: object) => void;
}) {
  const visual = assets.filter(asset => asset.role !== "pacing" && asset.role !== "voiceover");
  const [source, setSource] = useState<"asset" | "studio">("asset");
  const [assetId, setAssetId] = useState(shot.assetId);
  const [seconds, setSeconds] = useState(shot.seconds);
  const [offset, setOffset] = useState(shot.sourceStart ?? 0);
  const [framing, setFraming] = useState(shot.framing);
  const [crop, setCrop] = useState(shot.crop);
  const [voiceId, setVoiceId] = useState(shot.voiceId ?? "");
  const voiceDuration = assets.find(item => item.id === voiceId)?.duration;
  const [customCaption, setCustomCaption] = useState(false);
  const asset = visual.find(item => item.id === assetId);
  const video = source === "studio" || Boolean(asset && isClipAsset(asset.role));
  const available = source === "studio" ? shot.seconds : asset?.duration;
  const invalid = (source === "studio" && !output) || (video && offset + seconds > (available ?? 0) + 0.001);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    add({
      ...(source === "studio" ? output : {}), source, assetId, seconds, intentionalStill: !video && fields.has("intentionalStill"), sourceStart: video ? offset : 0, title: fields.get("title"),
      keepAudio: fields.get("keepAudio") === "on", voiceId: fields.get("voiceId"),
      framing, crop, select: fields.get("select") === "on",
      ...(customCaption ? { caption: fields.get("caption") } : {}),
    });
  }
  return <form className={styles.stack} onSubmit={submit}>
    <div className={styles.form}>
      <label className={styles.field}>版本名称<input name="title" maxLength={80} placeholder="例如：原声版、近景版" /></label>
      <label className={styles.field}>版本来源<select aria-label="版本来源" value={source} onChange={event => {
        const next = event.target.value as typeof source;
        setSource(next); setCrop(undefined);
        setOffset(0);
        setSeconds(next === "studio" ? shot.seconds : Math.min(shot.seconds, Math.floor(asset?.duration ?? shot.seconds)));
      }}><option value="asset">项目素材（图片、实拍或外部视频）</option>{output && <option value="studio">本镜制作结果 · {output.keepAudio ? "含模拟口型和配音" : "无声视频"}</option>}</select></label>
      {source === "asset" && <label className={styles.field}>版本画面素材<select aria-label="版本画面素材" value={assetId} onChange={event => {
        const value = event.target.value;
        const media = visual.find(item => item.id === value);
        setAssetId(value); setCrop(undefined);
        setOffset(0);
        setSeconds(Math.max(1, Math.min(shot.seconds, Math.floor(media?.duration ?? shot.seconds))));
      }}>{visual.map(item => <option value={item.id} key={item.id}>{roles[item.role]} · {item.name}</option>)}</select></label>}
      <label className={styles.field}>版本构图<select name="framing" value={framing} onChange={event => { setFraming(event.target.value as Shot["framing"]); setCrop(undefined); }}>
        <option value="fit">完整保留</option><option value="crop">竖屏裁切</option><option value="blur">模糊背景</option>
      </select></label>
      {video && <label className={styles.field}>版本截取起点（秒）<input type="number" min={0} step={0.01} required
        value={offset} onChange={event => setOffset(Number(event.target.value))} /></label>}
      <label className={styles.field}>版本时长（秒）<input type="number" min={1} max={15} required value={seconds || ""}
        onChange={event => setSeconds(Number(event.target.value))} /></label>
      <label className={styles.field}>版本配音<select name="voiceId" value={voiceId} onChange={event => setVoiceId(event.target.value)}>
        <option value="">无额外配音</option>{assets.filter(item => item.role === "voiceover").map(item =>
          <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
    </div>
    {voiceDuration && voiceDuration > seconds + 0.1 && <p role="status" className={styles.callout}>
      配音长 {voiceDuration.toFixed(1)} 秒，本版只有 {seconds} 秒。继续会截短声音，请调整时长或更换配音。
    </p>}
    {framing === "crop" && <CropControl crop={crop} change={setCrop} />}
    {asset && source === "asset" && (video || framing === "crop") &&
      <div className={styles.shotPreview}><SourcePreview asset={asset} key={asset.id} framing={framing} crop={crop}
        offset={offset} seconds={seconds} setOffset={setOffset} /></div>}
    {!video && <label className={styles.inlineField}><input key={assetId} name="intentionalStill" type="checkbox" /> 作为正式静图使用（未勾选时为静帧占位）</label>}
    {video && <label className={styles.inlineField}><input key={source + assetId} name="keepAudio" type="checkbox"
      defaultChecked={source === "studio" ? output?.keepAudio : shot.keepAudio} disabled={source === "studio" ? !output?.keepAudio : !asset?.audio} /> 保留源片声音</label>}
    <label className={styles.inlineField}><input type="checkbox" checked={customCaption} onChange={event => setCustomCaption(event.target.checked)} /> 自定义本版本字幕</label>
    {customCaption && <label className={styles.field}>版本字幕<textarea name="caption" maxLength={2000} placeholder="留空表示这个版本不显示字幕" /></label>}
    <label className={styles.inlineField}><input name="select" type="checkbox" defaultChecked /> 生成后立即选用</label>
    {video && available !== undefined && <p>源片 {available.toFixed(2)} 秒{invalid ? "，请调整截取起点或时长。" : "。"}</p>}
    <button className={styles.primary} disabled={busy || invalid || (source === "asset" && !asset)}>渲染并保存版本</button>
  </form>;
}

function CompareVersions({ draftId, versions, selected }: {
  draftId: string; versions: TimelineVersion[]; selected: string | null;
}) {
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [mutedSide, setMutedSide] = useState<"left" | "right">("right");
  const [playbackError, setPlaybackError] = useState("");
  const first = left || selected || versions[0].id;
  const second = right || versions.find(item => item.id !== first)?.id || "";
  const leftVideo = useRef<HTMLVideoElement>(null);
  const rightVideo = useRef<HTMLVideoElement>(null);
  const preview = (side: "left" | "right", id: string) => {
    const item = versions.find(version => version.id === id);
    return <div className={styles.stack}>
      <label className={styles.field}>{side === "left" ? "左侧比较版本" : "右侧比较版本"}
        <select aria-label={side === "left" ? "左侧比较版本" : "右侧比较版本"} value={id}
          onChange={event => (side === "left" ? setLeft : setRight)(event.target.value)}>
          <option value="" disabled>请选择版本</option>
          {versions.map(version => <option key={version.id} value={version.id}>{version.title}</option>)}
        </select>
      </label>
      {item && <>
        <video key={id} ref={side === "left" ? leftVideo : rightVideo} aria-label={side === "left" ? "左侧版本预览" : "右侧版本预览"}
          className={styles.video} controls muted={mutedSide === side} preload="metadata"
          src={`/api/shop?draft=${draftId}&timelineVersion=${item.id}`} />
        <p>{item.sourceName} · {item.seconds} 秒{item.sourceStart ? ` · 从 ${item.sourceStart} 秒截取` : ""}</p>
        {!!item.captions.length && <p className={styles.breakable}>{item.captions.map(cue => cue.text).join(" / ")}</p>}
      </>}
    </div>;
  };
  return <section className={styles.stack}>
    <div className={styles.grid}>{preview("left", first)}{preview("right", second)}</div>
    <div className={styles.actions}>
      <button type="button" disabled={!second} onClick={async () => {
        const clips = [leftVideo.current, rightVideo.current].filter((video): video is HTMLVideoElement => Boolean(video));
        setPlaybackError("");
        try {
          clips.forEach(video => { video.currentTime = 0; });
          await Promise.all(clips.map(video => video.play()));
        } catch {
          clips.forEach(video => video.pause());
          setPlaybackError("预览尚未加载，请稍后重试。");
        }
      }}><Play size={15} /> 从头同时播放</button>
      <button type="button" disabled={!second} onClick={() => setMutedSide(mutedSide === "right" ? "left" : "right")}>
        {mutedSide === "right" ? "切换为右侧声音" : "切换为左侧声音"}
      </button>
    </div>
    {playbackError && <p role="status">{playbackError}</p>}
  </section>;
}
