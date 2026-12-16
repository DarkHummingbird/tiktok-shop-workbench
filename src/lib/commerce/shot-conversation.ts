import { reviseAgentShot } from "./creation-agent";
import { readProduction } from "./production-store";
import { recordSkill } from "./skill-history";
import { store } from "./store";
import { motions, studioShot } from "./studio";
import { addressedShot, shotLines } from "./storyboard";

const clarifySkill = { id: "shot.clarify", version: 1 };
const revisionSkill = { id: "shot.revise", version: 2 };
const options = {
  light: { name: "光线", question: "你想要柔和自然光，还是有轮廓的侧光？" },
  framing: { name: "构图", question: "你想要商品特写、主体居中，还是保留环境和留白？" },
  motion: { name: "运镜", question: "你想让镜头缓慢推近、缓慢拉远，还是固定机位？" },
} as const;
type Focus = keyof typeof options;

type Proposal = {
  instruction: string;
  motion?: keyof typeof motions;
  framing?: "fit" | "crop" | "blur";
  changes: { label: string; before: string; after: string }[];
};
export type ShotConversation = {
  revision: number; version: number; messages: { role: "assistant" | "operator"; text: string }[];
  focus?: Focus; proposal?: Proposal; choices?: string[];
};

export function converseAboutShot(id: string, revision: number, shotId: string,
  command: "resume" | "send" | "confirm" | "discard", version: number, text: string) {
  const db = store();
  try {
    return db.transaction(() => {
      const draft = readProduction(id);
      if (draft.revision !== revision) throw new Error("草稿已更新，请重新打开后再修改镜头");
      const shot = draft.shots.find(item => item.id === shotId);
      if (!shot) throw new Error("请选择当前项目中的镜头");
      const row = db.prepare("SELECT payload FROM shot_conversations WHERE project=? AND shot=?").get(id, shotId) as { payload: string } | undefined;
      const saved = row && JSON.parse(row.payload) as ShotConversation;
      const thread: ShotConversation = saved?.revision === revision ? saved : {
        revision, version: saved?.version ?? 0, messages: saved?.messages ?? [],
      };
      if (command === "resume") return { thread };
      if (thread.version !== version) throw new Error("对话已更新，请重新读取后再继续");
      let updated;
      thread.choices = undefined;
      if (command === "discard") {
        if (!thread.proposal) throw new Error("当前没有待确认建议");
        thread.proposal = undefined;
        thread.focus = undefined;
        thread.messages.push({ role: "operator", text: "保留原镜头" }, { role: "assistant", text: "已撤回建议，分镜没有变化。" });
        recordSkill(id, revisionSkill, "已确认", "运营保留原镜头", shotId);
      } else if (command === "confirm") {
        const proposal = thread.proposal;
        if (!proposal || !proposal.changes.length) throw new Error("请先生成并检查修改建议");
        updated = reviseAgentShot(id, revision, shotId, proposal.instruction, true, proposal.motion, proposal.framing).draft!;
        thread.revision = updated.revision;
        thread.proposal = undefined;
        thread.focus = undefined;
        thread.messages.push({ role: "operator", text: "确认修改本镜" }, { role: "assistant", text: "已更新这一镜的分镜。可重新制作预览或剪辑版本。" });
        recordSkill(id, revisionSkill, "已确认", proposal.changes.map(change => change.label).join("、"), shotId);
      } else {
        thread.messages.push({ role: "operator", text });
        thread.proposal = undefined;
        const reply = suggest(text);
        thread.messages.push({ role: "assistant", text: reply });
      }
      thread.version += 1;
      thread.messages = thread.messages.slice(-40);
      db.prepare("INSERT INTO shot_conversations VALUES (?,?,?) ON CONFLICT(project,shot) DO UPDATE SET payload=excluded.payload")
        .run(id, shotId, JSON.stringify(thread));
      return { thread, draft: updated };

      function suggest(input: string): string {
        const number = draft.shots.findIndex(item => item.id === shotId) + 1;
        const address = addressedShot(input);
        if (address) {
          if (address.ordinal !== number) return ask(`当前选中第 ${number} 镜。请先切换到第 ${address.ordinal} 镜再发指令。`);
          input = address.instruction;
        }
        const matches = (Object.keys(options) as Focus[]).filter(key => input.includes(options[key].name));
        const direct = /^(把)?(画面(?:指令)?|镜头描述|台词|口播|时长)\s*(?:[AB]\s*)?(?:改|换|设|延长|缩短|[:：])|^\d+\s*秒/.test(input);
        if (direct) return propose(input);
        if (matches.length > 1) {
          thread.focus = undefined;
          return ask("请先选一个要改的方面：光线、构图还是运镜？");
        }
        const focus = matches[0] ?? thread.focus;
        if (!focus) return ask("你想先改光线、构图还是运镜？也可以直接告诉我台词或时长怎么改。");
        thread.focus = focus;
        const direction = input.replace(/^(优先)?(?:改|调整|先改|想改)?(?:光线|构图|运镜)[\s，、：:]*/, "").trim();
        if (!direction || /^(更?高级|高级感|好看)[。！]?$/.test(direction)) return ask(options[focus].question);
        if (focus === "motion") {
          const move = /推近|推进/.test(direction) ? "push" : /拉远|后退/.test(direction) ? "pull" : /固定|不动/.test(direction) ? "still" : undefined;
          if (!move) return ask(options.motion.question);
          return propose(`画面改成${shot!.direction.slice(0, 520)} 运镜：${motions[move]}。`, move);
        }
        const framing = focus === "framing" ? (/特写|居中|裁切/.test(direction) ? "crop" : /留白|完整|环境/.test(direction) ? "fit" : undefined) : undefined;
        return propose(`画面改成${shot!.direction.slice(0, 430)} ${options[focus].name}调整：${direction.slice(0, 140)}。`, undefined, framing);
      }
      function ask(reply: string) {
        thread.choices = !thread.focus ? ["光线", "构图", "运镜"]
          : thread.focus === "light" ? ["柔和自然光", "侧光勾勒轮廓，保留商品原色"]
          : thread.focus === "framing" ? ["商品特写", "主体居中", "保留环境和留白"] : ["缓慢推近", "缓慢拉远", "固定机位"];
        recordSkill(id, clarifySkill, "需补充", `第 ${draft.shots.findIndex(item => item.id === shotId) + 1} 镜 · ${reply}`, shotId);
        return reply;
      }
      function propose(instruction: string, motion?: keyof typeof motions, framing?: Proposal["framing"]) {
        const original = shot!;
        const proposed = reviseAgentShot(id, revision, shotId, instruction, false, motion, framing).shot!;
        const oldLines = shotLines(original, draft.script);
        const newLines = shotLines(proposed, draft.script);
        const changes = [
          { label: "画面", before: original.direction, after: proposed.direction },
          { label: "台词 A", before: oldLines.lineA, after: newLines.lineA },
          { label: "台词 B", before: oldLines.lineB, after: newLines.lineB },
          { label: "时长", before: `${original.seconds} 秒`, after: `${proposed.seconds} 秒` },
          ...(framing ? [{ label: "构图", before: original.framing, after: framing }] : []),
          ...(motion ? [{ label: "运镜", before: motions[studioShot(draft,original).motion.move], after: motions[motion] }] : []),
        ].filter(change => change.before !== change.after);
        thread.proposal = { instruction, motion, framing, changes };
        recordSkill(id, revisionSkill, "成功", changes.length ? `给出修改建议：${changes.map(change => change.label).join("、")}` : "镜头无需更改", shotId);
        return changes.length ? "这是修改前后的对比。可以继续给反馈，满意后再确认。" : "这条指令与当前镜头一致。";
      }
    }).immediate();
  } catch (error) {
    if (command !== "resume") recordSkill(id, revisionSkill, "失败", error instanceof Error ? error.message : "处理失败", shotId);
    throw error;
  }
}
