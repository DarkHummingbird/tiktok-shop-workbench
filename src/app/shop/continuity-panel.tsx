import Image from "next/image";
import { useState } from "react";
import { adviseJoin, tailDepth, continuityWarning, outcomes, startInstruction, type Observation } from "@/lib/commerce/continuity";
import type { Production, Shot } from "@/lib/commerce/storyboard";
import type { TimelineState } from "@/lib/commerce/timeline";
import styles from "./workbench.module.css";

export function ContinuityPanel({ draft, timeline, shot, disabled, save }: {
  draft: Production; timeline: TimelineState; shot: Shot; disabled: boolean; save: (shots: Shot[]) => void;
}) {
  const index = draft.shots.indexOf(shot);
  const previous = draft.shots[index - 1];
  const next = draft.shots[index + 1];
  const current = timeline[shot.id]?.selected;
  const selected = previous && timeline[previous.id]?.selected;
  const warning = continuityWarning(previous, shot, selected);
  const initial = current && shot.observations?.[current];
  const [state, setState] = useState(initial ? initial.state : "");
  const [result, setResult] = useState<Observation["result"]>(initial ? initial.result : "matched");
  const [person, setPerson] = useState(initial ? initial.person ?? "" : "");
  const [object, setObject] = useState(initial ? initial.object ?? "" : "");
  const [scene, setScene] = useState(initial ? initial.scene ?? "" : "");
  const [multiple, setMultiple] = useState(false);
  const [exact, setExact] = useState(false);
  const [changed, setChanged] = useState(false);
  const [drift, setDrift] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [useTail, setUseTail] = useState(false);
  const [failed, setFailed] = useState(false);
  const purpose = timeline[shot.id]?.versions.find(v => v.id === current)?.purpose;
  const draftOnly = purpose === "placeholder" || purpose === "simulation";
  const advice = adviseJoin({ multiple, draftOnly, exact, stale: timeline[shot.id]?.needsReview, unreadable: failed && !state.trim(),
    scene: changed, drift, depth: tailDepth(draft.shots, index), missing: result === "missing", early: result === "early" });
  const canLink = advice.choice !== "ask";
  const canContinue = canLink && !changed && !drift;
  function record(mode?: "continue" | "cut") {
    if (!current || !state.trim()) return;
    const note = { state: state.trim(), result, ...(person.trim() && { person: person.trim() }),
      ...(object.trim() && { object: object.trim() }), ...(scene.trim() && { scene: scene.trim() }) };
    save(draft.shots.map(item => {
      if (item.id === shot.id) return { ...item, observations: { ...item.observations, [current]: note } };
      if (item.id === next?.id && mode) return { ...item, handoff: { ...note, mode, ...(mode === "continue" && useTail && !failed && { useTail: true }), shotId: shot.id, versionId: current } };
      return item;
    }));
  }
  return <div className={styles.stack}>
    {shot.handoff && <div className={styles.callout}>
      <strong>{warning || "本镜已关联上镜选版"}</strong>
      <p>{startInstruction(shot.handoff)}{shot.handoff.useTail && " 首帧取自上镜选版的最后一帧。"}</p>
      <button type="button" disabled={disabled} onClick={() => save(draft.shots.map(item =>
        item.id === shot.id ? { ...item, handoff: undefined } : item))}>解除上镜关联</button>
    </div>}
    {current && <details className={styles.studioOptions} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>核对结尾与接镜 · {initial ? outcomes[initial.result] : "尚未核对"}</summary>
      <div className={styles.stack}>
        {expanded && <div className={styles.actions}>
          {(["first", "last"] as const).map(edge => <figure key={edge}>
            <Image unoptimized width={108} height={192} alt={edge === "first" ? "选用版本首帧" : "选用版本尾帧"}
              src={`/api/shop?draft=${draft.id}&timelineVersion=${current}&edge=${edge}`}
              onError={() => { setFailed(true); setUseTail(false); }} />
            <figcaption>{edge === "first" ? "实际开头" : "实际结尾"}</figcaption>
          </figure>)}
        </div>}
        {failed && <p role="alert">画面提取失败，请播放当前版本核对结尾。</p>}
        <p>预期结尾 · {shot.plannedEnd || shot.direction}</p>
        <label className={styles.field}>看完当前版本，记录实际结尾
          <input maxLength={240} placeholder="例如，右手仍持瓶，瓶盖还没打开" value={state} onChange={e => setState(e.target.value)} />
        </label>
        <details open={Boolean(initial && (initial.person || initial.object || initial.scene)) || undefined}>
          <summary>补充人物、商品与场景（可选）</summary>
          <div className={styles.form}>
            <label className={styles.field}>人物与持物手<input maxLength={100} value={person} placeholder="小乔左手扶杯" onChange={e => setPerson(e.target.value)} /></label>
            <label className={styles.field}>商品位置与朝向<input maxLength={100} value={object} placeholder="瓶盖在桌上，标签朝前" onChange={e => setObject(e.target.value)} /></label>
            <label className={styles.field}>场景与机位<input maxLength={100} value={scene} placeholder="餐桌左侧，平视" onChange={e => setScene(e.target.value)} /></label>
          </div>
        </details>
        <label className={styles.field}>动作进度<select value={result}
          onChange={e => setResult(e.target.value as Observation["result"])}>
          {Object.entries(outcomes).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        {next && <>
          <p>下一镜 · {next.direction}</p>
          <label className={styles.inlineField}><input type="checkbox" checked={changed} onChange={e => setChanged(e.target.checked)} />下一镜换场或换角度</label>
          <label className={styles.inlineField}><input type="checkbox" checked={drift} onChange={e => setDrift(e.target.checked)} />发现人物或商品外观偏移</label>
          <label className={styles.inlineField}><input type="checkbox" checked={multiple} onChange={e => setMultiple(e.target.checked)} />下一镜有多个独立动作</label>
          {draftOnly && <label className={styles.inlineField}><input type="checkbox" checked={exact} onChange={e => setExact(e.target.checked)} />需要精确对齐（当前仅为模拟或占位版）</label>}
          <p className={styles.flowHint} role="status">{advice.reason} 已选版本不会自动替换。</p>
        </>}
        {next && <label className={styles.inlineField}>
          <input type="checkbox" checked={useTail && canContinue} disabled={failed || disabled || !canContinue} onChange={event => setUseTail(event.target.checked)} />
          续拍时用这版尾帧做下一镜首帧，免生图费用。切换机位只传递文字。
        </label>}
        <div className={styles.actions}>
          <button type="button" disabled={disabled || !state.trim()} onClick={() => record()}>仅保存记录</button>
          {next && <>
            <button type="button" disabled={disabled || !state.trim() || !canContinue} onClick={() => record("continue")}>下一镜续拍</button>
            <button type="button" disabled={disabled || !state.trim() || !canLink} onClick={() => record("cut")}>切换机位接下一镜</button>
          </>}
        </div>
      </div>
    </details>}
  </div>;
}
