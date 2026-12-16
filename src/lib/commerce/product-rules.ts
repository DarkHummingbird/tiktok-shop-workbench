import type { Dossier } from "./compiler";

export type ProductContext = Pick<Dossier, "category" | "facts" | "guardrails">;
const packs = {
  bottle: { label: "瓶装", evidence: /瓶装|瓶身|瓶口|瓶盖|玻璃瓶|塑料瓶|棕瓶|旋盖瓶|旋盖|瓶体|饮料瓶|咖啡瓶|\bbottle[d]?\b/i, demo: "展示瓶身和原标签" },
  bag: { label: "袋装", evidence: /袋装|包装袋|自封袋|独立小袋|密封袋|撕口袋|\bpouch\b/i, demo: "展示袋身和包装标注" },
  can: { label: "易拉罐", evidence: /易拉罐|拉环罐|罐身.{0,6}拉环/, demo: "展示罐身和拉环" },
  box: { label: "盒装", evidence: /盒装|纸盒|盒身|翻盖盒|抽屉盒|\bcarton\b/i, demo: "展示盒身和外包装" },
};
export type Pack = keyof typeof packs;

// Do not infer an opening mechanism from a brand, claim, category or competitor brief.
export function productRules(dossier: ProductContext) {
  const facts = dossier.facts.split(/[，,。；;\n]/).filter(s => !/不是|并非|不含|无此|不带瓶盖|待核|未知|可能|不确定|未确认|非瓶装|非袋装/.test(s)).join("，");
  const matches = (Object.keys(packs) as Pack[]).filter(key => packs[key].evidence.test(facts));
  const pack = matches.length === 1 ? matches[0] : undefined;
  const front = /只拍正面|只有正面|仅有正面|不展示背面|禁止展示背面/.test(dossier.guardrails);
  const noZip = /无拉链|没有拉链|不带拉链/.test(facts);
  const noButton = /无纽扣|没有纽扣|无扣设计/.test(facts);
  const unpowered = /无需通电|无电池且不插电|纯手动|无电源|非电动/.test(facts);
  const banned = [...new Set(dossier.guardrails.split(/[;；\n。]/).flatMap(line =>
    line.match(/^\s*禁拍动作\s*[:：]\s*(.+)$/)?.[1].split(/[，,、]/).map(t => t.trim()).filter(Boolean) ?? []))];
  const demo = dossier.category === "clothing" ? (front ? "只展示正面版型和面料细节" : "展示上身、版型和面料细节")
    : pack ? packs[pack].demo : dossier.category === "food" ? "展示真实包装、标签和实物" :
      unpowered ? "展示实物和手动操作" : "展示真实尺寸和已核实的使用步骤";
  const notes = [demo, matches.length > 1 && "存在多种包装，请确认本镜展示哪一层",
    front && "只展示正面", noZip && "无拉链", noButton && "无纽扣", unpowered && "不演示通电",
    banned.length && "禁拍动作包括" + banned.join("、")].filter(Boolean).join("。");
  return { pack, label: pack && packs[pack].label, demo, notes, front, noZip, noButton, unpowered, banned };
}

export type RuleSet = ReturnType<typeof productRules>;
