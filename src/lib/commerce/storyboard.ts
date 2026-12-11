import type { CreativeEvidence } from "./planning";
import type { StudioConfig } from "./studio";
import { type Asset, type Dossier, type Format } from "./compiler";

export const playbooks = {
  ugc: {
    stages: ["开场钩子", "实物示范", "购买引导"],
    fields: [["presenter", "出镜人设"], ["problem", "受众痛点"], ["demo", "要拍的使用动作"], ["cta", "购买引导"]],
    instruction: "先确定谁来讲、解决什么问题，再写体验台词与实物演示。",
  },
  remake: {
    stages: ["开场结构", "演示节奏", "收尾转化"],
    fields: [["opening", "参考片开场时间与手法"], ["middle", "参考片中段时间与节奏"], ["ending", "参考片收尾时间与构图"], ["rewrite", "替换成自己商品的创意"]],
    instruction: "先试看参考片，手工记录三个时间段和镜头结构，再用自己的商品、台词和画面重写。",
  },
  drama: {
    stages: ["冲突开场", "冲突升级", "商品解法", "剧情收束"],
    fields: [["lead", "主角与目标"], ["opponent", "对手或阻碍"], ["setting", "场景与连续性"], ["resolution", "商品怎样参与解决"]],
    instruction: "先定义人物目标、阻碍和场景，再安排冲突、升级、解法与收束。",
  },
  skit: {
    stages: ["双人铺垫", "笑点反转", "商品揭晓"],
    fields: [["actorA", "角色 A"], ["actorB", "角色 B"], ["setup", "误会或铺垫"], ["punchline", "反转与笑点"]],
    instruction: "先确定双人关系与笑点，再分别编写 A、B 的台词和停顿。",
  },
} as const;

export type Beat = { action: string; lineA: string; lineB: string };
export type Shot = {
  id: string; beat: number; seconds: number; framing: "fit" | "crop" | "blur";
  assetId: string; refs: string[]; direction: string;
  voiceId?: string;
  sourceStart?: number;
  keepAudio?: boolean;
  dialogue?: { lineA: string; lineB: string };
};
export type Production = {
  id: string; revision: number; accountId: string; skuId: string; format: Format;
  renderVersion?: 2;
  creative?: CreativeEvidence & { code: string; groupId?: string };
  studio?: StudioConfig;
  refs: string[]; title: string; inputs: Record<string, string>; script: Beat[]; shots: Shot[];
};
export type NewProduction = Omit<Production, "revision">;

export const categoryAngles = {
  clothing: "展示上身、版型和面料细节",
  food: "展示真实包装、开袋实物和食用动作",
  general: "展示真实尺寸、安装或使用步骤",
};

export function seedScript(format: Format, inputs: Record<string, string>, dossier: Dossier, language = "中文") {
  const name = dossier.name;
  const proof = dossier.claims || dossier.facts;
  const angle = categoryAngles[dossier.category];
  const beat = (action: string, lineA = "", lineB = ""): Beat => ({ action, lineA, lineB });
  if (/^(en|english|英语)\b/i.test(language) || language === "英语") {
    switch (format) {
      case "ugc": return [
        beat(`${inputs.presenter}: open on the customer's problem (${inputs.problem}).`, "Here's how I use it."),
        beat(`Show the actual product in use: ${inputs.demo}.`, "Let me show you how it works."),
        beat(`Close on ${name}; CTA direction: ${inputs.cta}.`, "Check the product page for details."),
      ];
      case "remake": return [
        beat(`Use this opening structure: ${inputs.opening}. Original angle: ${inputs.rewrite}.`, "Watch this."),
        beat(`Follow this pacing: ${inputs.middle}. Demonstrate the actual ${name}.`, "Here's the part to look at."),
        beat(`Rebuild this ending with original footage: ${inputs.ending}.`, "You can find the details on the product page."),
      ];
      case "drama": return [
        beat(`Establish ${inputs.setting} and show the lead's goal: ${inputs.lead}.`, "I need to get this done."),
        beat(`Escalate the obstacle: ${inputs.opponent}.`, "", "How are you going to do that?"),
        beat(`Show ${name} contributing to the resolution: ${inputs.resolution}.`, "Let me try this."),
        beat("Pay off the opening with a reaction or action.", "That makes sense now."),
      ];
      case "skit": return [
        beat(`${inputs.actorA} and ${inputs.actorB} set up: ${inputs.setup}.`, "Can I show you something?", "Go on."),
        beat(`Hold for a reaction, then play the reversal: ${inputs.punchline}.`, "", "Wait, that's what you meant?"),
        beat(`Reveal the actual ${name} and demonstrate it.`, "Exactly. Look at this.", "Show me how it works."),
      ];
    }
  }
  switch (format) {
    case "ugc":
      return [
        beat(`${inputs.presenter} 以自拍视角展示真实使用场景。痛点：${inputs.problem}`, "这里有个实际用法，我演示给你看。"),
        beat(`${inputs.demo}。用商品近景${angle}。`, proof),
        beat(`回到 ${name} 实物，留出点击商品的位置。`, inputs.cta),
      ];
    case "remake":
      return [
        beat(`参考开场结构：${inputs.opening}。原创替换方向：${inputs.rewrite}。`),
        beat(`参考中段节奏：${inputs.middle}。使用自己的 ${name}，${angle}。`, proof),
        beat(`参考收尾构图：${inputs.ending}。使用原创商品收尾画面。`, "可以在商品页查看详情。"),
      ];
    case "drama":
      return [
        beat(`在 ${inputs.setting} 中建立角色目标：${inputs.lead}。用可见动作开场。`),
        beat(`让 ${inputs.opponent} 阻碍目标，延续服装、道具与站位。`),
        beat(`${inputs.resolution}。插入 ${name} 实物特写，${angle}。`, proof),
        beat("回扣开场冲突，用表情或动作完成收束。"),
      ];
    case "skit":
      return [
        beat(`${inputs.actorA} 与 ${inputs.actorB} 对话，建立铺垫：${inputs.setup}。`, inputs.setup),
        beat(`切到 B 的反应，留停顿后出现反转：${inputs.punchline}。`, "", inputs.punchline),
        beat(`两人回到同一画面，揭晓 ${name}，${angle}。`, proof, "给我看看怎么用。"),
      ];
  }
}

export function seedStoryboard(draft: Pick<Production, "format" | "script" | "inputs">, assets: Asset[], totalSeconds?: number): Shot[] {
  const product = assets.find(asset => asset.role === "product")!;
  const presenters = assets.filter(asset => asset.role === "presenter");
  const scene = assets.find(asset => asset.role === "scene");
  const timing = { ugc: [3, 5, 3], remake: [3, 4, 3], drama: [3, 4, 5, 3], skit: [4, 3, 4] }[draft.format];
  const baseTotal = timing.reduce((sum, seconds) => sum + seconds, 0);
  const target = totalSeconds ? Math.max(draft.script.length, Math.min(draft.script.length * 15, totalSeconds)) : baseTotal;
  const adjusted = timing.map(value => Math.max(1, Math.min(15, Math.round(value / baseTotal * target))));
  for (let delta = target - adjusted.reduce((sum, seconds) => sum + seconds, 0); delta !== 0;) {
    const index = adjusted.findIndex(seconds => delta > 0 ? seconds < 15 : seconds > 1);
    if (index < 0) break;
    adjusted[index] += Math.sign(delta);
    delta -= Math.sign(delta);
  }
  return draft.script.map((beat, index) => {
    const last = index === draft.script.length - 1;
    const opener = draft.format === "drama" ? scene ?? presenters[0] : presenters[0] ?? scene;
    const frame = index === 0 ? opener : draft.format === "skit" && index === 1 ? presenters[1] ?? presenters[0] : undefined;
    const refs = [frame?.id, product.id, ...((draft.format === "drama" && !last) || draft.format === "skit"
      ? presenters.map(asset => asset.id) : [])].filter((id): id is string => Boolean(id));
    return {
      id: crypto.randomUUID(), beat: index, seconds: adjusted[index], framing: index === 0 ? "blur" : "fit",
      assetId: (frame ?? product).id, refs: [...new Set(refs)], direction: beat.action.slice(0, 600),
    };
  });
}

export function addressedShot(text: string) {
  const match = text.match(/^第\s*([1-8一二三四五六七八])\s*(?:个)?镜(?:头)?[\s：:，,]*/);
  if (!match) return undefined;
  return { ordinal: Number(match[1]) || "一二三四五六七八".indexOf(match[1]) + 1, instruction: text.slice(match[0].length) };
}

export function shotLines(shot: Shot, script: Beat[]) {
  return shot.dialogue ?? { lineA: script[shot.beat].lineA, lineB: script[shot.beat].lineB };
}

export function timelineCues(format: Format, inputs: Record<string, string>, script: Beat[], shots: Shot[]) {
  let elapsed = 0;
  const cues: { startSec: number; endSec: number; text: string }[] = [];
  for (const shot of shots) {
    const start = elapsed;
    elapsed += shot.seconds;
    const lines = shotLines(shot, script);
    const lineA = format === "skit" && lines.lineA ? `A · ${inputs.actorA}: ${lines.lineA}` : lines.lineA;
    const lineB = format === "skit" && lines.lineB ? `B · ${inputs.actorB}: ${lines.lineB}` : lines.lineB;
    const dialogue = [lineA, lineB].map(line => line.replace(/[<>]/g, "").replace(/\n\s*\n/g, "\n").trim()).filter(Boolean);
    dialogue.forEach((text, index) => {
      const segment = shot.seconds / dialogue.length;
      cues.push({ startSec: start + index * segment, endSec: start + (index + 1) * segment, text });
    });
  }
  return cues;
}

export function timelineSrt(format: Format, inputs: Record<string, string>, script: Beat[], shots: Shot[]) {
  const stamp = (seconds: number) => new Date(seconds * 1000).toISOString().slice(11, 23).replace(".", ",");
  return timelineCues(format, inputs, script, shots).map((cue, i) =>
    `${i + 1}\n${stamp(cue.startSec)} --> ${stamp(cue.endSec)}\n${cue.text}\n`).join("\n");
}
