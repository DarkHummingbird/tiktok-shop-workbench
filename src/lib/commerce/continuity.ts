import type { Shot } from "./storyboard";

export const outcomes = {
  matched: "按计划完成",
  missing: "动作未完成",
  early: "提前完成",
} as const;
export type Observation = { result: keyof typeof outcomes; state: string; person?: string; object?: string; scene?: string };
export type Handoff = Observation & { shotId: string; versionId: string; mode: "continue" | "cut"; useTail?: boolean };

export function continuityWarning(previous: Shot | undefined, current: Shot, selected?: string | null) {
  const link = current.handoff;
  if (!link) return "";
  const note = previous?.observations?.[link.versionId];
  if (previous?.id !== link.shotId || selected !== link.versionId || note?.state !== link.state || note?.result !== link.result ||
      note.person !== link.person || note.object !== link.object || note.scene !== link.scene)
    return "上镜顺序、选版或结尾已变，请在剪辑页更新接镜或解除关联";
  return "";
}

export function startInstruction(link: Handoff) {
  const repair = link.result === "missing" ? "先补足未完成动作，再继续。"
    : link.result === "early" ? "跳过已经完成的动作，不重复表演。" : "";
  return (link.mode === "cut" ? "切换机位，重新构图并保留上镜事实。" : "延续上镜动作和运动方向。")
    + "起始状态：" + observedState(link) + "。" + repair;
}

export type JoinFacts = {
  rejected?: boolean; stale?: boolean; unreadable?: boolean; draftOnly?: boolean; exact?: boolean;
  missing?: boolean; early?: boolean; multiple?: boolean; scene?: boolean; angle?: boolean;
  drift?: boolean; depth?: number;
};

// These flags describe a reviewed transition, not a prediction from pixels.
export function adviseJoin(facts: JoinFacts) {
  if (facts.rejected || facts.stale || facts.unreadable || (facts.exact && facts.draftOnly))
    return { choice: "ask", reason: "先核对上镜选版和实际结尾，未确认前不要使用尾帧。" } as const;
  if (facts.missing || facts.early || facts.multiple)
    return { choice: "fix", reason: facts.missing ? "下一镜先补齐未完成的动作，或改选已完成的版本。"
      : facts.early ? "先跳过已完成的动作，核对下一镜从哪里开始。" : "先把独立动作拆成多个镜头。" } as const;
  if (facts.angle || facts.scene || facts.drift || (facts.depth ?? 0) >= 3)
    return { choice: "reset", reason: "建议切换机位，用核准图重新构图，保留结尾记录。" } as const;
  return { choice: "tail", reason: "同场同机位可续拍，先确认商品外观、持物手和动作方向。" } as const;
}

export function tailDepth(shots: Shot[], index: number) {
  let depth = 0;
  for (let i = index; i > 0 && shots[i]?.handoff?.useTail && shots[i].handoff?.shotId === shots[i-1].id; i--) depth++;
  return depth;
}

export function observedState(note: Observation) {
  return [note.state, note.person && "人物与持物手：" + note.person, note.object && "商品位置与朝向：" + note.object,
    note.scene && "场景与机位：" + note.scene].filter(Boolean).join("；");
}
