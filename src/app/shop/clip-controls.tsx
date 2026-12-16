"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { isClipAsset, type Asset } from "@/lib/commerce/compiler";
import { clipStart, type Crop } from "@/lib/commerce/clip-adjustments";
import { CAMERA_PRESETS, CAMERA_PRESET_CATEGORIES, cameraPresetPrompt, findPresetByPrompt } from "@/lib/camera-presets";
import type { Shot } from "@/lib/commerce/storyboard";
import styles from "./workbench.module.css";

export function CropControl({ crop = { x: .5, y: .5 }, change }: { crop?: Crop; change: (crop?: Crop) => void }) {
  return <div className={styles.cropControls}>
    <div className={styles.jobHeader}><strong>竖屏取景</strong><button type="button" onClick={() => change()}>恢复居中</button></div>
    {(["x", "y"] as const).map(axis => <label key={axis}>
      {axis === "x" ? "左右" : "上下"} · {Math.round(crop[axis] * 100)}%
      <input type="range" min="0" max="100" value={Math.round(crop[axis] * 100)}
        aria-label={axis === "x" ? "水平裁切位置" : "垂直裁切位置"}
        onChange={event => change({ ...crop, [axis]: Number(event.target.value) / 100 })} />
    </label>)}
    <small>仅超出竖屏的方向可移动。请检查包装和字幕是否完整。</small>
  </div>;
}

type SourcePreviewProps = {
  asset: Asset; framing: Shot["framing"]; crop?: Crop; offset: number; seconds: number;
  setOffset: (offset: number) => void;
};
export function SourcePreview({ asset, framing, crop, offset, seconds, setOffset }: SourcePreviewProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [message, report] = useState("");
  const playingRange = useRef(false);
  const isVideo = isClipAsset(asset.role);
  const url = "/api/shop?asset=" + asset.id;
  const style = framing === "crop" ? { objectFit: "cover" as const,
    objectPosition: (crop?.x ?? .5) * 100 + "% " + (crop?.y ?? .5) * 100 + "%" } : undefined;
  const valid = offset >= 0 && seconds > 0 && offset + seconds <= (asset.duration ?? 0) + .001;
  return <>
    <div className={styles.monitor}>
      {isVideo ? <video ref={video} controls preload="metadata" aria-label="原始视频素材" style={style}
        src={url} onLoadedMetadata={event => { if (offset > 0 && event.currentTarget.currentTime === 0) event.currentTarget.currentTime = offset; }}
        onPause={() => { playingRange.current = false; }}
        onTimeUpdate={event => {
          const player = event.currentTarget;
          if (playingRange.current && player.currentTime >= offset + seconds) player.pause();
        }} /> : <Image unoptimized src={url} alt={asset.name} width={320} height={480} style={style} />}
    </div>
    {isVideo && <>
      <div className={styles.actions}>
        <button type="button" onClick={() => {
          const player = video.current;
          if (!player) return;
          player.pause();
          const start = clipStart(player.currentTime, asset.duration ?? 0, seconds);
          if (start === undefined) return report("请先缩短镜头时长。");
          report(player.currentTime > start + .01 ? "剩余时长不足，已前移起点以保留本镜时长。" : "");
          player.currentTime = start;
          setOffset(start);
        }}>用当前画面作起点</button>
        <button type="button" disabled={!valid} onClick={() => {
          const player = video.current;
          if (!player) return;
          player.currentTime = offset;
          playingRange.current = true;
          void player.play().catch(() => report("无法播放源片，请检查素材。"));
        }}>试看截取段</button>
      </div>
      <small>源片 {offset.toFixed(2)}–{(offset + seconds).toFixed(2)} 秒 · 仅预览素材原声</small>
      {message && <p role="status">{message}</p>}
    </>}
  </>;
}

export function CameraMenu({ notes, fallback, apply }: { notes: string; fallback: string; apply: (text: string) => void }) {
  const parts = (notes.trim() || fallback).split("\n");
  const current = findPresetByPrompt(parts.at(-1));
  if (current) parts.pop();
  const body = parts.join("\n");
  const [warning, warn] = useState("");
  return <div>
    <label className={styles.field}>运镜指令预设
      <select value={current?.id ?? ""} onChange={event => {
        const preset = CAMERA_PRESETS.find(item => item.id === event.target.value);
        const text = preset ? [body, cameraPresetPrompt(preset, body)].filter(Boolean).join("\n") : body;
        if (text.length > 600) return warn("请先缩短运镜备注，原文已保留。");
        warn("");
        apply(text);
      }}>
        <option value="">不附加预设</option>
        {Object.entries(CAMERA_PRESET_CATEGORIES).map(([key, label]) => <optgroup label={label.zh} key={key}>
          {CAMERA_PRESETS.filter(preset => preset.category === key).map(preset =>
            <option key={preset.id} value={preset.id}>{preset.name.zh}</option>)}
        </optgroup>)}
      </select>
    </label>
    <small>预设写入下方视频指令，可继续修改。本地样片只演示「模拟运镜」中选择的动作。</small>
    {warning && <p role="alert">{warning}</p>}
  </div>;
}
