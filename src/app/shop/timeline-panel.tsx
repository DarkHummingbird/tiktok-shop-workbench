"use client";

import { useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Play, RotateCcw } from "lucide-react";
import { isClipAsset, roles, type Asset } from "@/lib/commerce/compiler";
import { playbooks, type Production, type Shot } from "@/lib/commerce/storyboard";
import type { StudioProgress } from "@/lib/commerce/studio";
import { timelineSources, type TimelineState, type TimelineVersion } from "@/lib/commerce/timeline";
import styles from "./workbench.module.css";

type Props = {
  draft: Production; shot: Shot; assets: Asset[]; timeline: TimelineState; studio: StudioProgress;
  busy: boolean; dirty: boolean;
  selectShot: (id: string) => void; moveShot: (by: number) => void; saveOrder: () => void; openStudio: () => void;
  add: (shotId: string, input: object) => void; fill: () => void; select: (shotId: string, id?: string) => void; confirm: (shotId: string, id: string) => void; assemble: () => void;
};

export function TimelinePanel({ draft, shot, assets, timeline, studio, busy, dirty, selectShot, moveShot, saveOrder, openStudio, add, fill, select, confirm, assemble }: Props) {
  let elapsed = 0;
  const slots: { shot: Shot; version?: TimelineVersion; start: number; end: number }[] = [];
  for (const item of draft.shots) {
    const slot = timeline[item.id];
    const version = slot?.versions.find(version => version.id === slot.selected);
    const start = elapsed;
    elapsed += version?.seconds ?? item.seconds;
    slots.push({ shot: item, version, start, end: elapsed });
  }
  const activeIndex = draft.shots.findIndex(item => item.id === shot.id);
  const done = slots.filter(item => item.version).length;
  const slot = timeline[shot.id];
  const stale = slots.filter(item => timeline[item.shot.id]?.needsReview).length;
  const currentVersion = slot?.versions.find(item => item.id === slot.selected);
  return <div className={styles.stack}>
    <div><h3>统一时间线</h3><p>先按分镜补齐还没选版本的镜头，再合成送审。需要换画面、原声或配音时，也可以单独做一个版本。</p></div>
    <div className={styles.toolbar}>
      {done < slots.length ? <button type="button" className={styles.primary} disabled={busy || dirty} onClick={fill}>按分镜补齐未选镜头</button>
        : null}
      <button type="button" className={styles.primary} disabled={busy || dirty || stale > 0 || done !== slots.length} onClick={assemble}>合成时间线并送审</button>
      <span>{done}/{slots.length} 镜已选版本 · {elapsed} 秒</span>
      {stale > 0 && <span role="status">{stale} 镜需要更新或确认沿用</span>}
    </div>
    <div className={styles.timelineStrip} role="group" aria-label="统一时间线镜头">
      {slots.map(({ shot: item, version, start, end }, index) => <button key={item.id} aria-pressed={item.id === shot.id}
        onClick={() => selectShot(item.id)} type="button">
        <strong>镜头 {index + 1} · {start}–{end} 秒</strong>
        <span>{version ? timelineSources[version.source] : "未选版本"}{timeline[item.id]?.needsReview ? " · 需核对" : ""}</span>
      </button>)}
    </div>
    <div className={styles.actions}>
      <button type="button" aria-label="时间线前移镜头" onClick={() => moveShot(-1)} disabled={busy || activeIndex === 0}><ArrowUp size={15} /></button>
      <button type="button" aria-label="时间线后移镜头" onClick={() => moveShot(1)} disabled={busy || activeIndex === draft.shots.length - 1}><ArrowDown size={15} /></button>
      <span>{playbooks[draft.format].stages[shot.beat]}</span>
      <button type="button" disabled={busy || !dirty} onClick={saveOrder}>保存镜头顺序</button>
      <button type="button" disabled={busy || !slot?.canRollback} onClick={() => select(shot.id)}><RotateCcw size={15} /> 回退上个选用版本</button>
    </div>
    <div className={styles.grid}>
      <details><summary>创建镜头版本</summary>
        <VersionForm key={shot.id} shot={shot} assets={assets} hasStudio={Boolean(studio.shots[shot.id]?.sync)}
          openStudio={openStudio} busy={busy} add={input => add(shot.id, input)} />
      </details>
      <div className={styles.stack}>
        <h3>当前选用版本</h3>
        {currentVersion && <div>
          <video className={styles.video} controls preload="metadata" aria-label="当前选用版本预览"
            src={`/api/shop?draft=${draft.id}&timelineVersion=${currentVersion.id}`} />
          <p><strong>{currentVersion.title}</strong> · {timelineSources[currentVersion.source]} · {currentVersion.seconds} 秒</p>
        </div>}
        {slot?.needsReview && currentVersion && <div className={styles.callout}>
          <p>当前选用版本可能早于本镜的脚本、分镜或制作设置。请重做，或在看过旧版后确认沿用。</p>
          {currentVersion.captions.length > 0 && <p>旧版字幕：{currentVersion.captions.map(cue => cue.text).join(" / ")}</p>}
          <button type="button" disabled={busy || dirty} onClick={() => confirm(shot.id, currentVersion.id)}>确认沿用旧版本</button>
        </div>}
        {!slot?.versions.length && <p>为本镜生成首个版本，随后可比较或切换。</p>}
        <ul className={styles.versionList}>{slot?.versions.map(version =>
          <li key={version.id}><div><strong>{version.title}</strong>
            <p>{timelineSources[version.source]} · {version.seconds} 秒{slot.outdated?.includes(version.id) ? " · 需核对" : ""}{version.voiceName ? ` · 配音 ${version.voiceName}` : ""}</p>
          </div>
          <button type="button" disabled={busy || version.id === slot.selected} onClick={() => select(shot.id, version.id)}>
            {version.id === slot.selected ? "已选用" : "选用此版本"}
          </button></li>)}</ul>
      </div>
    </div>
    {!!slot?.versions.length && <details><summary>并排比较</summary><CompareVersions key={shot.id} draftId={draft.id} versions={slot.versions} selected={slot.selected} /></details>}

  </div>;
}

function VersionForm({ shot, assets, hasStudio, busy, openStudio, add }: {
  shot: Shot; assets: Asset[]; hasStudio: boolean; busy: boolean; openStudio: () => void; add: (input: object) => void;
}) {
  const visual = assets.filter(asset => asset.role !== "pacing" && asset.role !== "voiceover");
  const [source, setSource] = useState<"asset" | "studio">("asset");
  const [assetId, setAssetId] = useState(shot.assetId);
  const [seconds, setSeconds] = useState(shot.seconds);
  const [offset, setOffset] = useState(shot.sourceStart ?? 0);
  const [customCaption, setCustomCaption] = useState(false);
  const asset = visual.find(item => item.id === assetId);
  const video = source === "studio" || Boolean(asset && isClipAsset(asset.role));
  const available = source === "studio" ? shot.seconds : asset?.duration;
  const invalid = (source === "studio" && !hasStudio) || (video && offset + seconds > (available ?? 0) + 0.001);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    add({
      source, assetId, seconds, sourceStart: video ? offset : 0, title: fields.get("title"),
      keepAudio: fields.get("keepAudio") === "on", voiceId: fields.get("voiceId"),
      framing: fields.get("framing"), select: fields.get("select") === "on",
      ...(customCaption ? { caption: fields.get("caption") } : {}),
    });
  }
  return <form className={styles.stack} onSubmit={submit}>
    <h3>创建镜头版本</h3>
    <div className={styles.form}>
      <label className={styles.field}>版本名称<input name="title" maxLength={80} placeholder="例如：原声版、近景版" /></label>
      <label className={styles.field}>版本来源<select aria-label="版本来源" value={source} onChange={event => {
        const next = event.target.value as typeof source;
        setSource(next);
        setOffset(0);
        setSeconds(next === "studio" ? shot.seconds : Math.min(shot.seconds, Math.floor(asset?.duration ?? shot.seconds)));
      }}><option value="asset">项目素材（图片、实拍或外部视频）</option><option value="studio">本镜模拟制作结果</option></select></label>
      {source === "asset" && <label className={styles.field}>版本画面素材<select aria-label="版本画面素材" value={assetId} onChange={event => {
        const value = event.target.value;
        const media = visual.find(item => item.id === value);
        setAssetId(value);
        setOffset(0);
        setSeconds(Math.max(1, Math.min(shot.seconds, Math.floor(media?.duration ?? shot.seconds))));
      }}>{visual.map(item => <option value={item.id} key={item.id}>{roles[item.role]} · {item.name}</option>)}</select></label>}
      <label className={styles.field}>版本构图<select name="framing" defaultValue={shot.framing}>
        <option value="fit">完整保留</option><option value="crop">居中裁切</option><option value="blur">模糊背景</option>
      </select></label>
      {video && <label className={styles.field}>版本截取起点（秒）<input type="number" min={0} step={0.01} required
        value={offset} onChange={event => setOffset(Number(event.target.value))} /></label>}
      <label className={styles.field}>版本时长（秒）<input type="number" min={1} max={15} required value={seconds || ""}
        onChange={event => setSeconds(Number(event.target.value))} /></label>
      <label className={styles.field}>版本配音<select name="voiceId" defaultValue={shot.voiceId ?? ""}>
        <option value="">无额外配音</option>{assets.filter(item => item.role === "voiceover").map(item =>
          <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
    </div>
    {video && <label className={styles.inlineField}><input key={source + assetId} name="keepAudio" type="checkbox"
      defaultChecked={source === "studio" || shot.keepAudio} disabled={source === "asset" && !asset?.audio} /> 保留源片声音</label>}
    <label className={styles.inlineField}><input type="checkbox" checked={customCaption} onChange={event => setCustomCaption(event.target.checked)} /> 自定义本版本字幕</label>
    {customCaption && <label className={styles.field}>版本字幕<textarea name="caption" maxLength={2000} placeholder="留空表示这个版本不显示字幕" /></label>}
    <label className={styles.inlineField}><input name="select" type="checkbox" defaultChecked /> 生成后立即选用</label>
    {source === "studio" && !hasStudio && <button type="button" onClick={openStudio}>先制作本镜模拟口型</button>}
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
    <h3>并排比较</h3>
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
