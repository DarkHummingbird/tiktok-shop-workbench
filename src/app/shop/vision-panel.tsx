"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { VisionReport, VisionRow } from "@/lib/commerce/vision-report";
import type { Production } from "@/lib/commerce/storyboard";
import type { TimelineState, TimelineVersion } from "@/lib/commerce/timeline";
import styles from "./workbench.module.css";

const labels = { product: "商品保真", action: "人物动作", story: "剧情连贯" };
const verdict = { clear: "无提醒", recheck: "待人工核对", issue: "修改建议", unknown: "待补证据", skip: "不适用" };
const effects = { detail: "局部推近 · 突出商品", move: "轻微横移 · 演示动作节奏", bridge: "上镜尾帧淡出 · 演示衔接" };
const concerns = (row: VisionRow) => row.checks.filter(item => item.status === "issue" || item.status === "unknown");
const media = (draft: string, version: string) => `/api/shop?draft=${draft}&timelineVersion=${version}`;

export function VisionSummary({ report }: { report: VisionReport }) {
  return <span>{report.rows.length} 镜 · {report.rows.filter(item => concerns(item).length).length} 镜有提醒 · {report.rows.filter(row =>
    row.checks.some(item => item.status === "recheck")).length} 镜已返工待人工核对</span>;
}

export function FrozenVisionReport({ report }: { report: VisionReport }) {
  return <details>
    <summary>随片视觉质检 · 模拟 · <VisionSummary report={report} /></summary>
    <p>送审时的模拟报告，仅供演练。请逐镜回放后再做审核决定。</p>
    {report.rows.map((row, index) => <div key={row.versionId} className={styles.callout}>
      <strong>第 {index+1} 镜 · {row.start}–{row.start+row.seconds} 秒 · {row.title}</strong>
      {row.checks.filter(item => item.status !== "skip" && item.status !== "clear").map(item =>
        <p key={item.axis}>{labels[item.axis]} · {item.message} {item.suggestion}</p>)}
      {!row.checks.some(item => item.status !== "skip" && item.status !== "clear") && <p>模拟回包未提示问题。</p>}
    </div>)}
  </details>;
}

type Props = {
  initialTarget?: string; draft: Production; timeline: TimelineState; clips: TimelineVersion[];
  request: <T>(body?: object, query?: string) => Promise<T>;
  operate: (task: () => Promise<void>, label: string) => Promise<void>;
  update: (next: TimelineState) => void;
  select: (shotId: string) => void;
};

function Evidence({ url, title }: { url: string; title: string }) {
  const [failed, setFailed] = useState(false);
  return <figure>
    {failed ? <p>无法读取</p> : <Image unoptimized src={url} alt={title} width={112} height={180} onError={() => setFailed(true)} />}
    <figcaption>{title}</figcaption>
  </figure>;
}

function RepairForm({ row, index, project, candidates, generate, adopt }: {
  row: VisionRow; index: number; project: string; candidates: TimelineVersion[];
  generate: (instruction: string, effect: string) => void; adopt: (id: string) => void;
}) {
  const issue = row.checks.find(check => check.status === "issue") ?? row.checks.find(check => check.status === "recheck");
  const [instruction, setInstruction] = useState(candidates[0]?.visionRepair?.instruction ??
    (row.checks.filter(check => check.status === "issue").map(check => check.suggestion).join("\n") || issue?.suggestion || ""));
  const [effect, setEffect] = useState<string>(candidates[0]?.visionRepair?.effect ??
    (issue?.axis === "story" ? "bridge" : issue?.axis === "action" ? "move" : "detail"));
  const candidate = candidates.find(item => item.visionRepair?.instruction === instruction.trim() && item.visionRepair.effect === effect);
  if (!issue) return null;
  return <div className={styles.visionRepair}>
    <label className={styles.field}>第 {index+1} 镜返工要求
      <textarea rows={3} maxLength={600} value={instruction} onChange={event => setInstruction(event.target.value)} />
    </label>
    <div className={styles.actions}>
      <label className={styles.field}>本地示意效果
        <select value={effect} onChange={e => setEffect(e.target.value)}>
          {Object.entries(effects).filter(([value]) => value !== "bridge" || index > 0).map(([value, label]) =>
            <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {!candidate && <button type="button" className={styles.primary} disabled={!instruction.trim()}
        onClick={() => generate(instruction.trim(), effect)}>生成本镜返工候选</button>}
    </div>
    <small>文字存入本版提示词。模拟只演示所选效果，保留声音、字幕和时长，不能修复真实商品或人体动作。</small>
    {candidates.length > 0 && !candidate && <button type="button" onClick={() => {
      const last = candidates[0].visionRepair!;
      setInstruction(last.instruction); setEffect(last.effect);
    }}>查看上次候选</button>}
    {candidate && <>
      <div className={styles.visionCompare}>
        <figure><video aria-label="返工前版本" controls preload="metadata" src={media(project, row.versionId)} /><figcaption>当前选版</figcaption></figure>
        <figure><video aria-label="返工候选" controls preload="metadata" src={media(project, candidate.id)} /><figcaption>模拟候选 · 尚未替换</figcaption></figure>
      </div>
      <details><summary>本镜返工提示词</summary><p style={{whiteSpace:"pre-wrap"}}>{candidate.visionRepair?.prompt}</p></details>
      <button type="button" className={styles.primary} onClick={() => adopt(candidate.id)}>选用本镜候选并复检</button>
    </>}
  </div>;
}

export function VisionPanel({ initialTarget, draft, clips, timeline, request, update, operate, select }: Props) {
  const [history, setHistory] = useState<VisionReport[]>([]);
  const [opened, setOpened] = useState(false);
  const [reportId, setReportId] = useState("");
  const [targetShot, setTargetShot] = useState<string | undefined>(initialTarget);
  const [selectedIndex, setFocus] = useState<number>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request<VisionReport[]>(undefined, `?visionHistory=${draft.id}`).then(result => {
      if (active) setHistory(current => current.length ? current : result);
    }, () => { if (active) setError("历史报告读取失败，请重新打开项目。"); });
    return () => { active = false; };
  }, [draft.id, request]);
  const report = history.find(item => item.id === reportId) ?? history[0];
  const current = report && report.id === history[0].id && report.revision === draft.revision &&
    report.rows.length === clips.length && report.rows.every((row, i) => row.versionId === clips[i].id && row.shotId === clips[i].shotId);
  const focus = selectedIndex ?? Math.max(0, report?.rows.findIndex(item =>
    report.targetShot ? item.shotId === report.targetShot : concerns(item).length > 0) ?? 0);
  const row = report?.rows[focus];
  const productId = row?.measurements?.productId ?? report?.productId;
  const requested = targetShot ?? history[0]?.targetShot;
  const exercise = clips.some(item => item.shotId === requested) ? requested : "";
  const base = { mode: "fixture", id: draft.id, revision: draft.revision };
  const target = { ...base, reportId: report?.id, shotId: row?.shotId, confirmed: true, expectedVersions: clips.map(clip => clip.id) };
  function run(label: string, task: () => Promise<void>) {
    setError(""); setStatus(label);
    void operate(async () => {
      try { await task(); }
      catch (failure) { setError(failure instanceof Error ? failure.message : "质检中断，请重试"); }
      finally { setStatus(""); }
    }, label);
  }
  async function inspect(expectedVersions: (string | null)[], index?: number, targetShot = exercise) {
    const result = await request<VisionReport>({ ...base, action: "vision-inspect", expectedVersions, targetShot });
    setHistory(items => [result, ...items].slice(0, 12));
    setTargetShot(result.targetShot ?? "");
    setFocus(index ?? Math.max(0, result.rows.findIndex(item => targetShot ? item.shotId === targetShot : concerns(item).length)));
    setReportId(result.id); setOpened(true);
  }
  return <section className={styles.inspection} aria-label="视觉质检">
    <details open={initialTarget ? true : undefined}>
      <summary>模拟视觉质检演练（可选）</summary>
      <div className={styles.actions}>
        <label className={styles.field}>模拟问题位置
          <select value={exercise} onChange={event => setTargetShot(event.target.value)}>
            <option value="">分散到开头三镜</option>
            {clips.map((clip, index) => <option key={clip.id} value={clip.shotId}>集中到第 {index+1} 镜</option>)}
          </select>
        </label>
        <button type="button" onClick={() => run("正在提取选版画面并模拟质检…", () => inspect(target.expectedVersions))}>
          {report ? "重新视觉质检" : "视觉质检 · 模拟"}</button>
      </div>
      <p>问题位置由你指定，用于练习逐镜返工，不代表实际缺陷。费用 ¥0。</p>
    </details>
    {(status || report) && <div className={styles.actions}>
      {report && <button type="button" onClick={() => setOpened(!opened)}>{opened ? "收起报告" : "查看质检报告"}</button>}
      <span role="status">{status || (report && <><strong>模拟 · {current ? "本次选版" : "历史选版"}</strong> · <VisionSummary report={report} /></>)}</span>
    </div>}
    {error && <p role="alert" className={styles.sample}>{error}</p>}
    {report && row && opened && <>
      <p className={styles.sample}>画面取自实际素材。模拟问题{report.targetShot ? "集中在第 " + (report.rows.findIndex(item => item.shotId === report.targetShot)+1) + " 镜" : "分散在开头三镜"}，仅供演练，不能作为真实检测或审核结论。</p>
      <div className={styles.actions}>
        <label className={styles.field}>质检历史
          <select value={report.id} onChange={event => { setReportId(event.target.value); setFocus(undefined); }}>
            {history.map((item, i) => <option key={item.id} value={item.id}>{i === 0 ? "最新 · " : ""}
              {new Date(item.created).toLocaleString("zh-CN")} · 草稿 {item.revision} · {item.id.slice(0, 6)}</option>)}
          </select>
        </label>
        <span>{current ? "选用新版后会重新检查整条时间线，旧版可回退。" : "历史报告只读，请用当前选版重新质检。"}</span>
      </div>
      <div className={styles.inspectionList} role="group" aria-label="视觉质检镜头">
        {report.rows.map((item, i) => <button key={item.shotId} type="button" aria-pressed={focus === i}
          data-warning={concerns(item).length > 0} onClick={() => setFocus(i)}>
          第 {i+1} 镜{concerns(item).length ? " · 提醒" : item.checks.some(check => check.status === "recheck") ? " · 已返工" : ""}
        </button>)}
      </div>
      <div className={styles.visionGrid}>
        <div>
          <h3>第 {focus+1} 镜 · {row.start}–{row.start+row.seconds} 秒 · {row.title}</h3>
          <div className={styles.visionFrames} key={report.id + row.versionId}>
            {productId && <Evidence url={`/api/shop?asset=${productId}`} title="商品对照" />}
            {focus > 0 && <Evidence url={media(draft.id, report.rows[focus-1].versionId)+"&edge=last"} title="上镜结尾" />}
            {row.readable && (["first","middle","last"] as const).map((edge,i) =>
              <Evidence key={edge} url={media(draft.id,row.versionId)+"&edge="+edge} title={["本镜开头","本镜中段","本镜结尾"][i]} />)}
          </div>
          {row.measurements && <div className={styles.callout}>
            <strong>本地实测 · 画面像素差异</strong>
            <p>{row.measurements.productDifference !== undefined && <>对照图与中段 {row.measurements.productDifference}% · </>}
              镜内变化 {row.measurements.movement}%
              {row.measurements.transition !== undefined && <> · 接镜变化 {row.measurements.transition}%</>}</p>
            <small>构图、背景和光线也会影响数值。请回放核对标签、人物动作与道具位置。</small>
          </div>}
          <p>商品 {report.sku} · {report.facts}</p>
          {report.guardrails && <p>限制 · {report.guardrails}</p>}
          <p>镜头要求 · {row.direction}</p>
          {row.end && <p>预期结尾 · {row.end}</p>}
          {current && <button type="button" onClick={() => select(row.shotId)}>定位本镜选版与回退</button>}
        </div>
        <div>
          {row.checks.map(item => <div className={styles.visionFinding} data-warning={item.status === "issue" || item.status === "unknown"} key={item.axis}>
            <strong>{labels[item.axis]} · {verdict[item.status]}</strong>
            <p>{item.message}</p>{!current && item.suggestion && <p>{item.suggestion}</p>}
          </div>)}
          {current && <RepairForm key={report.id + row.shotId} row={row} index={focus} project={draft.id}
            candidates={timeline[row.shotId].versions.filter(item => item.visionRepair?.reportId === report.id)}
            generate={(instruction, effect) => run("正在生成本镜模拟候选…", async () => {
              const result = await request<{ timeline: TimelineState }>({ ...target, action: "vision-repair", instruction, effect });
              update(result.timeline);
            })}
            adopt={versionId => run("正在选用候选并复检…", async () => {
              const next = await request<TimelineState>({ ...target, action: "vision-adopt", versionId });
              update(next);
              await inspect(draft.shots.map(item => next[item.id].selected), focus, report.targetShot ?? "");
            })} />}
        </div>
      </div>
    </>}
  </section>;
}
