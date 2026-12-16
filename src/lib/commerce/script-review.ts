import type { ShopAIProvider } from "./ai-catalog";
import { buildJudgePrompt, JUDGE_IDS, parseJudgeResponse, preservesFactTokens, type JudgeReport, type JudgeTier } from "@/lib/script-judge";
import { playbooks, type Beat, type Production } from "./storyboard";

type Field = keyof Beat;

export type ScriptChange = {
  id: string; beat: number; field: Field; before: string; after: string; tier: JudgeTier;
};

export type ShopScriptReview = {
  id: string; projectId: string; revision: number; created: number; mode: "mock" | "api";
  provider?: ShopAIProvider; model?: string;
  report: JudgeReport; changes: ScriptChange[]; prompt?: string;
  decidedAt: number | null; selected: string[]; resultRevision: number | null;
};

export function reviewSlot(shotId: number) {
  return { beat: Math.floor((shotId - 1) / 2), field: shotId % 2 === 1 ? "lineA" as const : "lineB" as const };
}

const introductions = /^(?:大家好[，、！!。,.\s]*|哈喽[，、！!。,.\s]*|(?:hi|hello) everyone[!,.:\s]+)(?:今天给大家介绍[：:，、\s]*)?/i;
const prose = /因此|综上所述|由此可见|\b(?:therefore|in conclusion|consequently)\b/i;
const stock = /必入神器|人手必备|绝绝子|谁懂啊|闭眼入|\b(?:game[ -]changer|must[ -]have)\b/i;
const slogan = /赶紧下单|不买就亏|错过不再|\b(?:buy now|order now|don't miss out)\b/i;
const abstractVisual = /^(?:展示产品效果|体现(?:商品)?品质|建立信任感|show product quality)[。.!\s]*$/i;

function spokenRewrite(text: string) {
  const rewritten = text.replace(introductions, "")
    .replace(/(?:综上所述|由此可见)[，、:：\s]*/g, "所以，")
    .replace(/因此/g, "所以")
    .replace(/\b(?:therefore|consequently)\b/gi, "so")
    .replace(/\bin conclusion\b/gi, "so");
  const trimmed = rewritten.trim();
  if (!trimmed || trimmed === text) return;
  const candidate = /^[a-z]/.test(trimmed) ? trimmed[0].toUpperCase() + trimmed.slice(1) : trimmed;
  const ratio = [...candidate].length / [...text].length;
  if (ratio < 0.8 || ratio > 1.2 || !preservesFactTokens(text, candidate) || !preservesFactTokens(candidate, text)) return;
  return candidate;
}

function judgeShots(draft: Production) {
  return draft.script.flatMap((beat, index) => [
    { shotId: index * 2 + 1, voiceover: beat.lineA, description: beat.action },
    { shotId: index * 2 + 2, voiceover: beat.lineB },
  ]);
}

export function scriptJudgePrompt(draft: Production) {
  return "请在 verdicts 中逐项返回 pace、voice、idea、structure、visual，无问题也保留空 issues 数组。只输出 JSON。\n"+buildJudgePrompt(judgeShots(draft), {
    styleLabel: playbooks[draft.format].stages.join(" / "),
    styleType: draft.format === "drama" ? "drama" : draft.format === "skit" ? "reversal" : undefined,
  });
}

export function parseShopScriptReview(draft: Production, content: string) {
  const raw=JSON.parse(content);
  if (!Array.isArray(raw?.verdicts) || !JUDGE_IDS.every(id=>raw.verdicts.some(
    (v:{judge?:unknown;issues?:unknown})=>v?.judge===id && Array.isArray(v.issues)))) {
    throw new Error("未返回完整的五项脚本评审，未写入报告，请核对本次费用");
  }
  const report = parseJudgeResponse(content, judgeShots(draft));
  const changes = report.rewrites.flatMap(rewrite => {
    const { beat, field } = reviewSlot(rewrite.shotId);
    const before = draft.script[beat][field];
    const after = rewrite.voiceover;
    if (before === after || after.length > (field === "lineA" ? 1400 : 600) || !preservesFactTokens(after, before)) return [];
    return [{ id: `${beat}-${field}`, beat, field, before, after, tier: rewrite.tier }];
  });
  return { report, changes };
}

export function simulateScriptJudges(draft: Production) {
  const shots = judgeShots(draft);
  const verdicts: JudgeReport["verdicts"] = JUDGE_IDS.map(judge => ({ judge, issues: [] }));
  const [pace, voice, idea, structure, visual] = verdicts.map(item => item.issues);
  const rewrites: JudgeReport["rewrites"] = [];
  const firstVoice = shots.find(item => item.voiceover.trim());
  const lastVoice = shots.findLast(item => item.voiceover.trim());

  if (!firstVoice) {
    pace.push({ issue: "全稿没有台词。请确认以可见动作开场，或补一句有具体信息的开场口播。", tier: "taste" });
  }
  for (const shot of shots) {
    const line = shot.voiceover.trim();
    const opening = line.match(introductions)?.[0].trim();
    const formal = line.match(prose)?.[0];
    const generic = line.match(stock)?.[0];
    const closing = line.match(slogan)?.[0];
    if (shot === firstVoice && opening) {
      pace.push({ shotId: shot.shotId, issue: `「${opening}」先打招呼，建议首句直接进入场景、问题或实物动作。`, tier: "default" });
    }
    if (line.length > (/\p{Script=Han}/u.test(line) ? 65 : 145)) {
      pace.push({ shotId: shot.shotId, issue: `「${line.slice(0, 36)}」所在句偏长，建议拆句并试读核对时长。`, tier: "default" });
    }
    if (opening || formal) {
      voice.push({ shotId: shot.shotId, issue: `「${opening || formal}」偏书面或像固定开场，建议按日常说话方式表达。`, tier: "default" });
      const replacement = spokenRewrite(line);
      if (replacement) rewrites.push({ shotId: shot.shotId, voiceover: replacement, tier: "default" });
    }
    if (generic || opening) {
      idea.push({ shotId: shot.shotId, issue: `「${generic || opening}」可以套到很多商品上，建议保留实际使用动作或可核对的细节。`, tier: "taste" });
    }
    if (shot === lastVoice && closing) {
      structure.push({ shotId: shot.shotId, issue: `「${closing}」用口号收尾，建议把最后一句接回演示或给出具体查看方式。`, tier: "default" });
    }
    if (shot.description && abstractVisual.test(shot.description.trim())) {
      visual.push({ shotId: shot.shotId, issue: `「${shot.description}」描述的是目的，建议写清楚谁、对什么物体、做了什么动作。`, tier: "invariant" });
    }
  }
  const seen = new Set<string>();
  draft.script.forEach((beat, index) => {
    const action = beat.action.trim();
    if (seen.has(action)) structure.push({
      shotId: index * 2 + 1, issue: `「${action.slice(0, 80)}」重复前一段的画面任务，建议加入新的动作或信息。`, tier: "default",
    });
    seen.add(action);
  });

  const content = JSON.stringify({ verdicts, rewrites, descriptionRewrites: [],
    summary: "本地规则检查。请结合实际口播、商品依据和拍摄条件决定是否采纳。" });
  return { ...parseShopScriptReview(draft, content), prompt: scriptJudgePrompt(draft) };
}
