"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Volume2, VolumeX, X } from "lucide-react";
import { clipSourceLabel, previewPosition, previewCaptions, type TimelineVersion } from "@/lib/commerce/timeline";
import styles from "./workbench.module.css";

function stamp(seconds: number) {
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

type Props = {
  project: string; clips: TimelineVersion[]; stale: string[]; disabled: boolean;
  visible: boolean; selectShot: (id: string) => void;
};

export function TimelinePreview({ project, clips, stale, visible, disabled, selectShot }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const serial = useRef(0);
  const current = useRef({ index: 0, start: 0 });
  const [time, setTime] = useState(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const starts: number[] = [];
  let total = 0;
  for (const item of clips) {
    starts.push(total);
    total += item.seconds;
  }
  useEffect(() => {
    if (dialog.current?.open) dialog.current.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index]);
  const clip = clips[index];
  const subtitles = clip ? previewCaptions(clip, time - starts[index]) : [];

  function stop() {
    serial.current++;
    video.current?.pause();
    dialog.current?.close();
  }
  useEffect(() => {
    if (!visible) stop();
  }, [visible]);

  function seek(position: number, resume: boolean) {
    const target = previewPosition(clips, position);
    const player = video.current;
    if (!target || !player || !dialog.current?.open) return;
    const token = ++serial.current;
    const src = "/api/shop?draft=" + encodeURIComponent(project) + "&timelineVersion=" + encodeURIComponent(clips[target.index].id);
    setError("");
    current.current = target;
    setIndex(target.index);
    setTime(target.start + target.offset);
    if (!resume || position >= total) player.pause();
    if (player.getAttribute("src") !== src || player.error) {
      player.src = src;
      player.load();
    }
    player.currentTime = target.offset;
    if (resume && position < total) {
      void player.play().catch(() => {
        if (serial.current === token && !player.error) setError("播放中断，请点击播放继续。");
      });
    }
  }

  function toggle() {
    if (playing) { serial.current++; video.current?.pause(); }
    else seek(time >= total ? 0 : time, true);
  }

  return <>
    <button type="button" disabled={disabled || !clips.length} onClick={() => {
      dialog.current?.closest("main")?.querySelectorAll<HTMLMediaElement>("video, audio").forEach(el => el.pause());
      dialog.current?.showModal();
      seek(0, true);
    }}><Play size={15} /> 连播预览</button>
    <dialog ref={dialog} className={styles.cutDialog} aria-label="时间线连播预览"
      onCancel={stop} onClose={() => { video.current?.pause(); setPlaying(false); }}
      onKeyDown={event => {
        if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLInputElement) return;
        if (event.key === " ") { event.preventDefault(); toggle(); }
      }}>
      <div className={styles.jobHeader}>
        <div><h2>连播预览 · {clips.length} 镜</h2><p>按当前顺序播放已选版本。此处不会生成文件或送审。</p></div>
        <button type="button" aria-label="关闭连播" onClick={stop}><X size={18} /></button>
      </div>
      <div className={styles.cutScreen}>
        <div className={styles.cutViewport}>
          <video ref={video} playsInline muted={muted} aria-label="时间线连续播放" onClick={toggle}
            onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onError={() => { if (dialog.current?.open) setError("本镜文件无法播放，请检查或替换选用版本。"); }}
            onTimeUpdate={event => {
              const pos = current.current;
              const item = clips[pos.index];
              if (item && !event.currentTarget.seeking && event.currentTarget.readyState >= 1)
                setTime(pos.start + Math.min(item.seconds, event.currentTarget.currentTime));
            }}
            onEnded={() => {
              const next = current.current.index + 1;
              if (next < clips.length) seek(starts[next], true);
              else { setTime(total); setPlaying(false); }
            }} />
          {subtitles.length > 0 && <div className={styles.cutCaption}>{subtitles.map(cue => cue.text).join("\n")}</div>}
        </div>
        <div className={styles.cutQueue}>
          {clips.map((item, i) => <button type="button" key={item.id} aria-pressed={i === index} onClick={() => seek(starts[i], playing)}>
            <strong>镜头 {i + 1} · {stamp(starts[i])}–{stamp(starts[i] + item.seconds)}</strong>
            <span>{clipSourceLabel(item)} · {item.title}</span>
            <small>{[item.keepAudio && "原声", item.voiceName && "配音 " + item.voiceName].filter(Boolean).join(" + ") || "无声音"}
              {stale.includes(item.shotId) && " · 旧版待核对"}</small>
          </button>)}
        </div>
      </div>
      <div className={styles.cutControls}>
        <button type="button" aria-label={playing ? "暂停连播" : "播放时间线"} onClick={toggle}>{playing ? <Pause size={16}/> : <Play size={16}/>}</button>
        <button type="button" aria-label="从头连播" onClick={() => seek(0, true)}><RotateCcw size={16}/></button>
        <input type="range" aria-label="整片播放位置" min="0" max={total} step="0.05" value={time}
          onChange={event => seek(event.target.valueAsNumber, playing)} />
        <output>{stamp(time)} / {stamp(total)}</output>
        <button type="button" aria-label={muted ? "开启声音" : "静音"} onClick={() => setMuted(!muted)}>{muted ? <VolumeX size={16}/> : <Volume2 size={16}/>}</button>
        {clip && <button type="button" className={styles.primary} onClick={() => { stop(); selectShot(clip.shotId); }}>回到镜头 {index + 1} 调整</button>}
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </dialog>
  </>;
}
