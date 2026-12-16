import { useState } from "react";
import { applyDirections, shotLines, type Production } from "@/lib/commerce/storyboard";
import styles from "./workbench.module.css";

// Work against a snapshot. An autosave can advance revision while this is open.
// Never silently move an edit onto a different shot or changed script.
export function DirectionEditor({ draft, change, busy }: {
  draft: Production; change: (draft: Production) => void; busy: boolean;
}) {
  const [batch, setBatch] = useState<{ snapshot: string; values: Record<string,string> }>();
  const snapshot = JSON.stringify([draft.id, draft.script, draft.shots]);
  if (!batch) return <button type="button" disabled={busy} onClick={() => setBatch({
    snapshot, values: Object.fromEntries(draft.shots.map(s => [s.id, s.direction])),
  })}>只改画面</button>;
  const stale = snapshot !== batch.snapshot;
  const changed = draft.shots.filter(s => batch.values[s.id]?.trim() !== s.direction).length;
  const valid = draft.shots.every(s => batch.values[s.id]?.trim());
  function apply() {
    if (!batch || stale || !valid) return;
    const shots = applyDirections(draft.shots, batch.values);
    const configs = { ...draft.studio?.shots };
    for (const [i, shot] of shots.entries()) {
      const config = configs[shot.id];
      if (config && config.frame.notes === draft.shots[i].direction) {
        configs[shot.id] = { ...config, frame: { ...config.frame, notes: shot.direction } };
      }
    }
    const studio = draft.studio && { ...draft.studio, shots: configs };
    change({ ...draft, shots, studio });
    setBatch(undefined);
  }
  return <dialog ref={node => {
    if (node && !node.open) node.showModal();
  }} aria-label="只改画面" onCancel={() => setBatch(undefined)} className={styles.directionDialog}>
    <div className={styles.stack}>
    <strong>只改画面 · {draft.shots.length} 镜</strong>
    <p>保留镜头顺序、时长、台词和素材。应用后请核对自定义首帧与运镜备注。</p>
    {stale ? <p role="alert">分镜已变化，请取消后重新打开。</p> : draft.shots.map((s,i) => {
      const { lineA, lineB } = shotLines(s, draft.script);
      return <label key={s.id} className={styles.field}>
        第 {i+1} 镜 · 第 {s.beat+1} 段 · {s.seconds} 秒
        <small>{[lineA && "A · "+lineA, lineB && "B · "+lineB].filter(Boolean).join(" / ") || "无台词"}</small>
        <textarea maxLength={600} value={batch.values[s.id]} onChange={e => setBatch({
          snapshot, values: { ...batch.values, [s.id]: e.target.value },
        })}/>
      </label>;
    })}
    {!valid && !stale && <p role="alert">每镜都需填写画面描述。</p>}
    <div className={styles.actions}>
      <button type="button" onClick={() => setBatch(undefined)}>取消</button>
      <button type="button" disabled={busy || stale || !changed || !valid} onClick={apply}>应用到草稿（{changed} 镜）</button>
    </div>
    </div>
  </dialog>;
}
