import type { Category } from "./compiler";

export function reviewChecklist(category: Category) {
  const product = {
    clothing: "核对颜色、面料、版型和尺码",
    food: "核对包装、分量、配料与功效表达",
    general: "核对材质、尺寸、功能及演示条件",
  }[category];
  return {
    product, claims: "卖点与证据一致，无虚构体验或背书",
    rights: "确认人物、音乐与素材的使用权",
    disclosure: "已检查发布时是否需要 AIGC 披露",
    delivery: "确认整片、台词、画幅和字幕",
  };
}

export function reviewFindings(input: {
  claims: string; evidence: string; guardrails: string; lines: string[];
  shots: { refs: string[] }[]; productIds: string[];
}) {
  const findings: string[] = [];
  if (input.claims && !input.evidence) findings.push("SKU 列出了可用卖点，但未填写卖点依据。");
  const missing = input.shots.flatMap((shot, index) =>
    shot.refs.some(id => input.productIds.includes(id)) ? [] : [index + 1]);
  if (missing.length) findings.push(`镜头 ${missing.join("、")} 未绑定商品原图，请核对画面是否需要商品参照。`);
  const spoken = input.lines.join("\n").toLowerCase();
  const forbidden = input.guardrails.split(/[,，;；、\n]+/).map(term => term.trim().replace(/^(?:禁止|禁用|不得|避免|不要)\s*/, ""))
    .filter(term => term.length > 1 && spoken.includes(term.toLowerCase()));
  if (forbidden.length) findings.push(`台词命中 SKU 限制词：${forbidden.join("、")}`);
  return findings;
}
