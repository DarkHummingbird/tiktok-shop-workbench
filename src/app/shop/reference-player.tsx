"use client";

import { useRef, useState } from "react";
import styles from "./workbench.module.css";

export function ReferencePlayer({ assetId, request, cuts, onCuts }: {
  assetId: string;
  request: <T>(body: object) => Promise<T>;
  cuts?: number[];
  onCuts?: (cuts: number[]) => void;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const [localCuts, setLocalCuts] = useState<number[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const points = onCuts ? cuts : localCuts;

  async function detect() {
    setBusy(true);
    setError("");
    try {
      const times = await request<number[]>({ action: "reference-cuts", id: assetId });
      // Ignore a result if the operator has switched reference clips.
      if (player.current) (onCuts ?? setLocalCuts)(times);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "检测失败，可播放参考片手工记录。");
    } finally {
      setBusy(false);
    }
  }

  return <div className={styles.stack}>
    <video ref={player} className={styles.referenceVideo} aria-label="节奏参考片" controls preload="metadata"
      src={"/api/shop?asset=" + encodeURIComponent(assetId)} />
    <button type="button" disabled={busy} onClick={() => void detect()}>{busy ? "正在检测切点…" : "本地检测参考片切点"}</button>
    {error && <p role="alert">{error}</p>}
    {points && <div className={styles.actions} role="group" aria-label="参考片切点">
      <span>{points.length ? "跳到切点" : "未检测到明显切点，可手工记录节奏。"}</span>
      {points.map(time => <button key={time} type="button" onClick={() => {
        if (player.current) player.current.currentTime = time;
      }}>{time.toFixed(2)} 秒</button>)}
    </div>}
  </div>;
}
