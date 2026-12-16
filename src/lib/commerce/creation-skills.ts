import type { Dossier, Format } from "./compiler";
import { applyDirections, playbooks, shotLines, type Production } from "./storyboard";

const routes: [Format, RegExp][] = [
  ["remake", /参考|仿拍|改编|竞品|同款节奏|remake/i],
  ["skit", /双人|两人|搭档|对话|反转|skit/i],
  ["drama", /剧情|短剧|故事|冲突|drama/i],
  ["ugc", /测评|种草|体验|口播|开箱|ugc/i],
];

const questions: Record<string, string> = {
  presenter: "谁来出镜？例如店员、日常使用者或只拍手部。",
  problem: "你希望解决观众的哪个具体问题？",
  demo: "镜头里能实际演示哪个使用动作？",
  cta: "片尾想请观众做什么？例如去商品页看尺寸。",
  opening: "在右侧播放参考片，看看开头怎么抓住注意力。请带上时间，例如「0–3 秒，商品特写」。",
  middle: "中段怎么展示商品？例如「3–9 秒，切到使用动作」。",
  ending: "最后几秒如何收尾？例如「9–12 秒，定格商品」。",
  rewrite: "哪些内容要换成你自己的卖点或场景？",
  lead: "主角是谁，想达成什么目标？请用逗号分开，例如「小夏，想喝冰咖啡」。",
  opponent: "什么人或什么事挡住了主角？",
  setting: "故事发生在哪里？有哪些要保持一致的道具？",
  resolution: "商品怎样参与解决这个问题？说一个能拍出来的动作。",
  actorA: "角色 A 是谁？",
  actorB: "角色 B 是谁，和 A 是什么关系？",
  setup: "角色 A 说了什么引发误会？直接写台词，例如「这是我的水杯吧？」",
  punchline: "角色 B 怎么回应才有反转？直接写台词，不用再写角色名。",
};

export const creationSkills = {
  routeBrief: {
    id: "brief.route", version: 1,
    run(brief: string): Format | undefined {
      const matches = routes.filter(([, pattern]) => pattern.test(brief));
      return matches.length === 1 ? matches[0][0] : undefined;
    },
  },
  amend: { id: "brief.amend", version: 1 },
  clarify: {
    id: "brief.clarify", version: 3,
    extract(format: Format, brief: string) {
      const parts = brief.split(/[；;\n]/);
      return Object.fromEntries(playbooks[format].fields.flatMap(([key, label]) => {
        const prefix = parts.find(part => part.trimStart().startsWith(label + "：") || part.trimStart().startsWith(label + ":"));
        const value = prefix?.trimStart().slice(label.length + 1).trim().slice(0, 300);
        return value ? [[key, value]] : [];
      }));
    },
    run(format: Format, inputs: Record<string, string>) {
      const field = playbooks[format].fields.find(([key]) => !inputs[key]);
      return field ? { key: field[0], label: field[1], text: questions[field[0]] } : undefined;
    },
  },
  concepts: {
    id: "creative.concepts", version: 1,
    run(format: Format, dossier: Dossier, inputs: Record<string, string>) {
      const opening: Record<Format, [string, string]> = {
        ugc: [`让「${inputs.problem}」先出现在画面里，再由${inputs.presenter}出镜。`, `先展示「${inputs.demo}」的结果，再回到操作前。`],
        remake: [`保留参考片的开场结构「${inputs.opening}」，画面换成自己的商品实拍。`, `先亮出「${inputs.rewrite}」，再借用参考片中段的切换节奏。`],
        drama: [`在${inputs.setting}里用一个动作交代目标「${inputs.lead}」。`, `开场就呈现阻碍「${inputs.opponent}」，再解释主角要做什么。`],
        skit: [`让${inputs.actorA}先提出误会「${inputs.setup}」。`, `先给${inputs.actorB}一个出乎意料的反应，再揭晓两人的误会。`],
      };
      return opening[format].map((direction, id) => ({
        id, title: id === 0 ? "按情境展开" : "把钩子提前", direction,
        product: dossier.name, stages: playbooks[format].stages,
      }));
    },
  },
  reviseShot: {
    id: "shot.revise", version: 1,
    run(draft: Production, shotId: string, instruction: string) {
      const shot = draft.shots.find(item => item.id === shotId);
      if (!shot) throw new Error("请选择当前项目中的镜头");
      const duration = instruction.match(/^(?:把)?(?:时长)?\s*(?:改成|改为|设为|延长到|缩短到)?\s*(\d+)\s*秒[。！!]?$/);
      const line = instruction.match(/^(?:把)?(?:台词|口播)\s*([AB])?\s*(?:改成|改为|换成|[:：])\s*(.+)$/i);
      const direction = instruction.match(/^(?:把)?(?:画面|画面指令|镜头描述)\s*(?:改成|改为|换成|[:：])\s*(.+)$/);
      if (duration) return { ...shot, seconds: Number(duration[1]) };
      if (line) {
        const content = line[2].replace(/^[「“"]|[」”"]$/g, "").trim();
        if (!content) throw new Error("请提供替换后的台词");
        return { ...shot, dialogue: { ...shotLines(shot, draft.script), [line[1]?.toUpperCase() === "B" ? "lineB" : "lineA"]: content } };
      }
      if (direction) return applyDirections([shot], { [shot.id]: direction[1] })[0];
      throw new Error("请说清要改画面、台词还是时长。例如「把画面改成手部特写」「把台词 B 改成让我试试」「时长改成 4 秒」。");
    },
  },
};
