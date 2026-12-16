import { shotPurpose } from "./sequence-plan";
import { productRules } from "./product-rules";
import { captionReadingSeconds, cuesToSrt } from "./timeline";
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

export const MAX_SHOTS = 24;

export type Beat = { action: string; lineA: string; lineB: string };
export type Shot = {
  id: string; beat: number; seconds: number; framing: "fit" | "crop" | "blur"; crop?: import("./clip-adjustments").Crop;
  assetId: string; refs: string[]; direction: string;
  plannedEnd?: string;
  observations?: Record<string, import("./continuity").Observation>;
  handoff?: import("./continuity").Handoff;
  voiceId?: string;
  sourceStart?: number;
  keepAudio?: boolean;
  dialogue?: { lineA: string; lineB: string };
};
export type Production = {
  id: string; revision: number; accountId: string; skuId: string; format: Format;
  renderVersion?: 2;
  director?: import("./director-plan").Director;
  creative?: CreativeEvidence & { code: string; groupId?: string };
  studio?: StudioConfig;
  refs: string[]; title: string; inputs: Record<string, string>; script: Beat[]; shots: Shot[];
};
export type NewProduction = Omit<Production, "revision">;

// Keep a short speaker label separate from goals and stage directions.
export function speakerNames(format: Format, inputs: Record<string, string>) {
  const role = (description: string, fallback: string) => {
    const name = description?.trim().split(/[：:，,。；;\n]|准备|提前|正在|打算|(?<=.)想(?=[^，。；\s])|突然|需要|试图|打断|赶到|敲门|按门铃|\s+(?:wants?|needs?|tries?)\s/i)[0].trim();
    return name && name.length <= 12 ? name : fallback;
  };
  if (format === "skit") return [role(inputs.actorA, "角色 A"), role(inputs.actorB, "角色 B")];
  if (format === "drama") {
    const obstacle = /^(?:午休|时间|天气|雨天|下雨|堵车|没时间|来不及|排队|没有人|无人)/.test(inputs.opponent?.trim());
    return [role(inputs.lead, "主角"), obstacle ? "第二人" : role(inputs.opponent, "对手")];
  }
  return [inputs.presenter || "出镜人"];
}

function spokenLine(actor: string, text: string) {
  const line = text.trim();
  if (!line.startsWith(actor)) return text;
  const rest = line.slice(actor.length).trimStart();
  const speech = rest.replace(/^(?:(?:说|问|回答|回应|笑道)\s*[:：，,]|[:：])\s*/, "");
  if (speech && speech !== rest) return speech.replace(/^[“「](.+)[”」]$/, "$1");
  return /^把.+(?:当成|认成|看成|误当)/.test(rest) ? "我" + rest : text;
}

export function seedScript(format: Format, inputs: Record<string, string>, dossier: Dossier, language = "中文") {
  const name = dossier.name;
  const proof = dossier.claims || dossier.facts;
  const angle = productRules(dossier).demo;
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
        beat(`参考开场结构：${inputs.opening}。原创替换方向：${inputs.rewrite}。`, `先看看这款${name}。`),
        beat(`参考中段节奏：${inputs.middle}。使用自己的 ${name}，${angle}。`, proof),
        beat(`参考收尾构图：${inputs.ending}。使用原创商品收尾画面。`, "可以在商品页查看详情。"),
      ];
    case "drama":
      return [
        beat(`在 ${inputs.setting} 中建立角色目标：${inputs.lead}。用可见动作开场。`, "再给我一点时间，马上就好。"),
        beat(`让 ${inputs.opponent} 阻碍目标，延续服装、道具与站位。`, "糟了，得抓紧了。"),
        beat(`${inputs.resolution}。插入 ${name} 实物特写，${angle}。`, proof),
        beat("用完成后的结果回应开场，交代道具最终去向。", "好了，来看看吧。"),
      ];
    case "skit": {
      const [a, b] = speakerNames(format, inputs);
      return [
        beat(`${inputs.actorA} 与 ${inputs.actorB} 对话，建立铺垫：${inputs.setup}。`, spokenLine(a, inputs.setup)),
        beat(`切到 B 的反应，留停顿后出现反转：${inputs.punchline}。`, "", spokenLine(b, inputs.punchline)),
        beat(`两人回到同一画面，揭晓 ${name}，${angle}。`, proof, "给我看看怎么用。"),
      ];
    }
  }
}

// Only use explicit, contiguous time ranges. Scene detection alone cannot
// decide which cuts correspond to the opening, demonstration and ending.
export function referenceTiming(inputs: Record<string, string>) {
  const ranges = ["opening", "middle", "ending"].map(key =>
    inputs[key]?.trim().match(/^(\d+(?:\.\d+)?)\s*秒?\s*(?:到|至|[~～–—-])\s*(\d+(?:\.\d+)?)\s*(?:秒|s\b|$|[，,：:\s])/i));
  let previous = 0;
  const timing: number[] = [];
  for (const range of ranges) {
    if (!range || Number(range[1]) !== previous) return;
    const end = Number(range[2]);
    if (end <= previous || end > 15) return;
    timing.push(end - previous);
    previous = end;
  }
  return timing;
}

type Outline = Pick<Production, "format" | "script" | "inputs">;
export function beatSeconds(draft: Outline, totalSeconds?: number) {
  const template = { ugc: [3, 5, 3], remake: [3, 4, 3], drama: [3, 4, 5, 3], skit: [4, 3, 4] }[draft.format];
  const timing = (draft.format === "remake" && referenceTiming(draft.inputs)) || template;
  const baseTotal = timing.reduce((sum, seconds) => sum + seconds, 0);
  const target = Math.max(timing.length, totalSeconds ?? Math.round(baseTotal));
  if (!Number.isInteger(target) || target > 90 || timing.length !== draft.script.length)
    throw new Error("请核对脚本段落与目标时长，每段至少 1 秒，整片最多 90 秒");
  const durations = timing.map(weight => Math.max(1, Math.floor(weight * target / baseTotal)));
  // Distribute rounding residue in order of the largest remaining deficit.
  while (durations.reduce((a,b) => a+b, 0) !== target) {
    const sign = durations.reduce((a,b) => a+b, 0) < target ? 1 : -1;
    const deficit = timing.map((w, i) => sign < 0 && durations[i] <= 1 ? -Infinity : sign * (w * target / baseTotal - durations[i]));
    durations[deficit.indexOf(Math.max(...deficit))] += sign;
  }
  // The mock voices share a shot in equal windows. Borrow only spare
  // seconds from other beats, keeping the requested duration and beat order.
  if (target <= 24 && (draft.format === "skit" || draft.format === "drama")) {
    const names = speakerNames(draft.format, draft.inputs);
    const minimum = draft.script.map(beat => {
      const lengths = [beat.lineA, beat.lineB].map((line, index) => line.trim()
        ? captionReadingSeconds(names[index] + " · " + line) : 0).filter(Boolean);
      return Math.min(15, Math.max(2, Math.ceil(Math.max(0, ...lengths) * lengths.length)));
    });
    for (let i = 0; i < durations.length; i++) {
      while (durations[i] < minimum[i]) {
        const spare = durations.map((seconds, index) => seconds - minimum[index]);
        const most = Math.max(...spare);
        if (most <= 0) break;
        durations[spare.indexOf(most)]--;
        durations[i]++;
      }
    }
  }
  return durations;
}

export function seedStoryboard(draft: Outline, assets: Asset[], totalSeconds?: number): Shot[] {
  const product = assets.find(asset => asset.role === "product")!;
  const presenters = assets.filter(asset => asset.role === "presenter");
  const scene = assets.find(asset => asset.role === "scene");
  const durations = beatSeconds(draft, totalSeconds);
  const target = durations.reduce((sum, seconds) => sum + seconds, 0);
  const count = target <= 24 ? durations.length : Math.max(6, Math.ceil(target / 7.5));
  // A reference can put most of the time into just one beat.
  const parts = durations.map(seconds => Math.ceil(seconds / 15));
  for (let i = parts.reduce((sum, n) => sum + n, 0); i < count; i++) {
    const spans = durations.map((seconds, j) => seconds / parts[j]);
    parts[spans.indexOf(Math.max(...spans))]++;
  }
  return draft.script.flatMap((beat, index): Shot[] => {
    const last = index === draft.script.length - 1;
    const opener = draft.format === "drama" ? scene ?? presenters[0] : presenters[0] ?? scene;
    const frame = index === 0 ? opener : draft.format === "skit" && index === 1 ? presenters[1] ?? presenters[0] : undefined;
    const refs = [frame?.id, product.id, ...((draft.format === "drama" && !last) || draft.format === "skit"
      ? presenters.map(asset => asset.id) : [])].filter((id): id is string => Boolean(id));
    const cutaways = {
      ugc: ["切到使用细节，延续上个动作，保留可见的商品结构。", "回到体验者的自然反应，保持商品朝向。"],
      remake: ["切到自有商品的正面细节，只沿用参考片的节奏。", "拉开景别展示同一使用场景，不带入竞品文字。"],
      drama: ["切到人物视线落点，承接上一动作后的物品位置。", "反打人物的反应，保持场景方位和道具归属。"],
      skit: ["留在听者的表情，听完再反应，不重复说话。", "切回双人关系，保持手中物品归属和左右站位。"],
    }[draft.format];
    const extraViews = [
      "跟随视线移向动作落点，保留上镜左右关系。",
      "从侧前方交代物品和使用环境的关系，保持可见面朝向。",
      "停在动作完成后的状态，留出转场停顿。",
    ];
    return Array.from({ length: parts[index] }, (_, part): Shot => {
      const seconds = Math.floor(durations[index] / parts[index]) + Number(part < durations[index] % parts[index]);
      const assetId = (part === 1 && (draft.format === "ugc" || draft.format === "remake") ? product : frame ?? product).id;
      const purpose = shotPurpose(draft.format,index,part,parts[index]);
      const direction = part === 0 ? beat.action
        : target >= 30 ? purpose + "。承接上一镜的道具位置和人物站位。"
        : (cutaways[part - 1] ?? extraViews[part - 1 - cutaways.length] ?? "留在动作完成后的画面。")
          + " 承接" + playbooks[draft.format].stages[index] + "，不重复前镜动作。";
      return {
        id: crypto.randomUUID(), beat: index, seconds, framing: index === 0 && !part ? "blur" : "fit",
        assetId, refs: [...new Set(refs)], direction: direction.slice(0, 600),
        // Cutaways are silent unless the operator explicitly assigns dialogue.
        ...(part > 0 && { dialogue: { lineA: "", lineB: "" } }),
      };
    });
  });
}

export function addressedShot(text: string) {
  const match = text.match(/^第\s*(\d+|[一二三四五六七八九十]{1,3})\s*(?:个)?镜(?:头)?[\s：:，,]*/);
  if (!match) return undefined;
  const digits = "零一二三四五六七八九";
  const raw = match[1];
  const [tens, ones] = raw.split("十");
  const ordinal = /^\d+$/.test(raw) ? Number(raw) : ones === undefined ? digits.indexOf(raw)
    : (tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0);
  return { ordinal, instruction: text.slice(match[0].length) };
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
  return cuesToSrt(timelineCues(format, inputs, script, shots));
}

// Text skills can suggest camera directions only. Slot identity and all editorial
// fields come from the current board, never from a model response.
export function applyDirections(shots: Shot[], response: unknown): Shot[] {
  if (!response || typeof response !== "object" || Array.isArray(response) ||
      !shots.length || Object.keys(response).length !== shots.length ||
      new Set(shots.map(s => s.id)).size !== shots.length)
    throw new Error("分镜数量或编号有变化，请重新核对画面建议");
  const values = response as Record<string, unknown>;
  return shots.map(shot => {
    const text = values[shot.id];
    if (!Object.hasOwn(values, shot.id) || typeof text !== "string" || !text.trim() || text.trim().length > 600)
      throw new Error("请为每个镜头提供 1 到 600 字的画面描述，保留原镜头编号");
    return { ...shot, direction: text.trim() };
  });
}
