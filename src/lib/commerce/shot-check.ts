import { requestedMoves, requests } from "./camera";
import { auditStory, locationOf } from "./story-audit";
import type { ProductContext } from "./product-rules";
import { observedState, type Observation } from "./continuity";
import { motions, studioShot, type StudioShot } from "./studio";
import type { Production, Shot } from "./storyboard";

type Brief = {
  guardrails: string; camera: StudioShot["motion"]["move"]; action: string;
  note: string; repair?: string; frame?: string; end?: string; link?: Observation;
};

// Only flag explicit conflicts. A restriction in the dossier is not a request.
// Keep negations scoped to a clause so "不要推近，改为拉远" still checks 拉远.
function receivedBySamePerson(state: string, request: string) {
  const receiver = state.match(/([A-Za-z]|[甲乙丙]|[一-龥]{2,4}?)\s*(?:已经|已)?接(?:稳|过|住)/)?.[1];
  const target = request.match(/(?:交给|递给|递出给)\s*([A-Za-z]|[甲乙丙]|[一-龥]{2,4})/)?.[1];
  return receiver && target ? receiver === target : /再|重复/.test(request);
}

export function checkBrief({ guardrails, camera, action, note, frame, end, link, repair }: Brief) {
  const state = link && observedState(link);
  const opened = state?.split(/[，。；,;]/).some(s => !/尚未|未开|没(?:有)?(?:拧|开|取)|没打开|未拧/.test(s) &&
    /(?:瓶盖|杯盖|盖子).{0,8}(?:拧下|取下|打开|放在|放到|已放|在桌上|已开)|已(?:经)?(?:打开|拧开|取下)(?:瓶盖|杯盖|盖子)/.test(s));
  const issues: string[] = [];
  const fields = { "画面指令": action, "运镜备注": note, "首帧要求": frame, "预期结尾": end, "返工要求": repair };
  for (const [label, text] of Object.entries(fields)) {
    if (!text || (label === "首帧要求" && text === action)) continue;
    const flag = (question: string) => issues.push(label + " · " + question);
    for (const part of requests(text)) {
      if (/(?:不承诺|禁止|无依据|不得|不能|不可|未核实|不宣传)[^，。；,;]*(?:防漏|不漏水)/.test(guardrails)
          && /防漏|滴水不漏|不漏水|不会洒/.test(part))
        flag("商品资料未支持防漏承诺，能否改成展示杯盖结构？");
      if (/只有正面|仅有正面|只拍正面|不展示背面|禁止展示背面/.test(guardrails) && /背面|背后图案|后背绣花|展示背部|拍摄背部/.test(part))
        flag("商品仅核准正面，能否改为正面细节？");
      if (/不沿用.*折扣|禁止.*折扣|不承诺.*折扣/.test(guardrails) && /折扣|半价|[一二三四五六七八九\d]折/.test(part))
        flag("商品限制不允许这项折扣，能否去掉促销信息？");
      if (/不添加功效|禁止.*功效|不得.*功效/.test(guardrails) && /治疗|治愈|减脂|降血糖|功效/.test(part))
        flag("商品资料未核准功效，能否改为展示实物？");
      if (state && link?.result !== "missing") {
        if (opened
            && /开盖|拧开|旋开|打开.{0,3}(?:瓶盖|盖子|杯盖)/.test(part.replace(/已(?:经)?(?:开盖|拧开|打开|旋开)|开盖后|开盖的/g,"")) && !/另一|第二|重新盖|盖回/.test(part))
          flag("上镜已经开盖，是否从开盖后的动作开始？");
        if (/接稳|已接过|接住|已递出/.test(state) && /递出|交给|递给/.test(part)
            && !/转交|还给|另一/.test(part) && receivedBySamePerson(state, part))
          flag("上镜已交接物品，能否改为接稳后的动作？");
      }
      if (requestedMoves(part).some(move => move !== camera))
        flag("与「" + motions[camera] + "」冲突，请修改文字或在分步制作中更换运镜。");
    }
  }
  return [...new Set(issues)];
}

export function shotIssues(draft: Production, shot: Shot, dossier: ProductContext, repair?: string) {
  const { motion, frame } = studioShot(draft, shot);
  const index = draft.shots.findIndex(item => item.id === shot.id);
  const conflicts = auditStory(draft, dossier, repair ? { id:shot.id, text:repair } : undefined)
    .filter(row => row.place === "分镜" && row.index === index && row.blocking);
  const warnings = checkBrief({ guardrails: dossier.guardrails, action: shot.direction, note: motion.notes, repair, camera: motion.move,
    frame: shot.handoff?.useTail ? undefined : frame.notes, end: shot.plannedEnd, link: shot.handoff });
  const distinct = conflicts.filter(row=>row.phrase!=="多种运镜" || !warnings.some(w=>w.startsWith("画面指令") && w.includes("运镜")));
  return [...warnings, ...distinct.map(row => locationOf(row).split(" · ").slice(1).join(" · "))];
}

export function assertShotReady(draft: Production, shot: Shot, dossier: ProductContext, repair?: string) {
  const [issue] = shotIssues(draft, shot, dossier, repair);
  if (issue) throw new Error("第 " + (draft.shots.findIndex(s => s.id === shot.id) + 1) + " 镜 · " + issue);
}
