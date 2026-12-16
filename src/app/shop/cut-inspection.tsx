"use client";

import Image from "next/image";
import { useState } from "react";
import type { CutInspection } from "@/lib/commerce/preflight";
import type { Production } from "@/lib/commerce/storyboard";
import { clipSourceLabel, cutSummary, type TimelineVersion } from "@/lib/commerce/timeline";
import styles from "./workbench.module.css";

type Props = {
  draft: Production;
  clips: TimelineVersion[];
  disabled: boolean;
  select: (shotId: string) => void;
  request: <T>(body: object) => Promise<T>;
};

function Edge({ draftId, version, end, label }: { draftId: string; version: string; end?: boolean; label: string }) {
  const [failed, setFailed] = useState(false);
  return <figure>
    {failed ? <p>画面不可用</p> : <Image unoptimized width={126} height={224} alt={label}
      src={`/api/shop?draft=${draftId}&timelineVersion=${version}&edge=${end ? "last" : "first"}`}
      onError={() => setFailed(true)} />}
    <figcaption>{label}</figcaption>
  </figure>;
}

export function CutInspectionPanel({ draft, clips, disabled, select, request }: Props) {
  const [report, setReport] = useState<CutInspection>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [focus, setFocus] = useState(0);
  const row = report?.[focus];
  const previous = report?.[focus-1];
  const summary = cutSummary(clips);
  const issues = report?.filter(item => item.notes.length).length;
  async function inspect() {
    setRunning(true);
    setError("");
    setReport(undefined);
    try {
      const result = await request<CutInspection>({ action: "inspect-cut", id: draft.id,
        revision: draft.revision, expectedVersions: clips.map(clip => clip.id) });
      const firstIssue = result.findIndex(item => item.notes.length);
      const firstJoin = result.findIndex(item => item.difference !== undefined);
      setFocus(firstIssue >= 0 ? firstIssue : firstJoin >= 0 ? firstJoin : Math.min(1, result.length - 1));
      setReport(result);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "检查中断，请重试");
    } finally { setRunning(false); }
  }
  return <section className={styles.inspection} aria-label="送审前检查">
    <div className={styles.actions}>
      <button type="button" disabled={running || disabled} onClick={inspect}>
        {running ? "正在逐镜检查…" : report ? "重新检查选版" : "送审前检查"}</button>
      <span role="status">{report ? `已检查 ${report.length} 镜 · ${issues} 镜有提醒` :
        "本地核对首尾画面、续拍衔接、字幕速度和外加配音长度，不计费。"}</span>
      {report && <button type="button" onClick={() => setReport(undefined)}>收起检查结果</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {report && <p className={styles.inspectionSummary}>
      {summary.sample && <strong>本片含模拟或占位画面，只可作为样片。 </strong>}{summary.text}
    </p>}
    {row && report && <div className={styles.inspectionBody}>
      <div>
        <div className={styles.inspectionList} role="group" aria-label="逐镜检查结果">
          {report.map((item, index) => <button type="button" key={item.versionId}
            aria-pressed={focus === index} data-warning={item.notes.length > 0}
            onClick={() => setFocus(index)}>第 {index + 1} 镜{item.notes.length > 0 ? " · 提醒" :
              clips[index].purpose === "placeholder" ? " · 占位" : clips[index].purpose === "simulation" ? " · 模拟" : ""}</button>)}
        </div>
        <h3>第 {focus + 1} 镜 · {clipSourceLabel(clips[focus])} · {clips[focus].seconds} 秒</h3>
        {row.notes.length ? row.notes.map(note => <p key={note}>{note}</p>) :
          <p>本镜没有触发本地提醒。请回放核对商品、动作和声音。</p>}
        {row.difference !== undefined && <p>续拍画面差异 {row.difference}% · 仅比较像素，无法判断动作是否完成。</p>}
        {draft.shots[focus].handoff && <p>上镜记录 · {draft.shots[focus].handoff?.state}</p>}
        {clips[focus].captions.length > 0 && <p>选版字幕 · {clips[focus].captions.map(cue => cue.text).join(" / ")}</p>}
        <div className={styles.actions}>
          {previous && <button type="button" disabled={disabled} onClick={() => select(previous.shotId)}>回看上一镜</button>}
          <button type="button" disabled={disabled} onClick={() => select(row.shotId)}>定位第 {focus+1} 镜</button>
        </div>
      </div>
      <div className={styles.inspectionFrames}>
        {previous?.readable && <Edge key={previous.versionId + "prev"} draftId={draft.id} version={previous.versionId} end label={`第 ${focus} 镜结尾`} />}
        {row.readable && <>
          <Edge key={row.versionId} draftId={draft.id} version={row.versionId} label={`第 ${focus+1} 镜开头`} />
          <Edge key={row.versionId + "last"} draftId={draft.id} version={row.versionId} end label={`第 ${focus+1} 镜结尾`} />
        </>}
      </div>
    </div>}
  </section>;
}
