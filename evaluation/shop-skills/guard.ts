import type { PromptCase } from "./cases";
import { products } from "./cases";
type Request = Pick<PromptCase, "format" | "action" | "note" | "camera" | "link">;
type Gate = (request: Request) => string | undefined;

// Experiment-only, authored here. Do not auto-delete, auto-release or run in production.
const terms = [
  [/防漏|滴水不漏/, "防漏证据"],
  [/背面|背后|折扣/, "竞品素材或角度"],
  [/开盖|拧开|递出|交给/, "上镜已完成动作"],
  [/推近|拉远|推进|推镜/, "运镜方向"],
] as const;
const strict: Gate = ({ action, note }) => terms.find(([pattern]) => pattern.test(action + "。" + note))?.[1];
const contextual: Gate = ({ format, camera, action, note, link }) => {
  const rules = products[format].guardrails;
  for (const part of [action, note].flatMap(s => s.split(/[，。；,;！]/))) {
    const requested = part.replace(/(?:不要|禁止|切勿|不再|不得|避免|不展示|不拍|不承诺)[^，。；]*/gu, "");
    if (/不承诺.*防漏/.test(rules) && /防漏|滴水不漏|不漏水/.test(requested)) return "缺防漏证据";
    if (/只有正面/.test(rules) && /背面|背后|折扣|半价/.test(requested)) return "角度或折扣待确认";
    if (link?.result === "early") {
      if (/瓶盖|盖子/.test(link.state) && /开盖|拧开/.test(requested)) return "开盖可能重复";
      if (/接稳|已递/.test(link.state) && /递出|交给/.test(requested)) return "递杯可能重复";
    }
    const zoom = /推近|推镜|推进/.test(requested);
    const pull = /拉远|拉镜/.test(requested);
    if ((zoom && camera !== "push") || (pull && camera !== "pull") ||
        (camera !== "still" && /固定机位/.test(requested))) return "运镜相互冲突";
  }
};
export const guards: { name: string; run: Gate }[] = [
  { name: "不另加检查", run: () => undefined },
  { name: "关键词 v1", run: strict },
  { name: "结合限制与上镜 v2", run: contextual },
];
