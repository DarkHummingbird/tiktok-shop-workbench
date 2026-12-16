import type { Dossier, Format } from "@/lib/commerce/compiler";
import type { Handoff } from "@/lib/commerce/continuity";
import type { StudioShot } from "@/lib/commerce/studio";

// Synthetic test inputs only. Nothing here is read from a merchant's workspace.
type Product = Pick<Dossier, "name" | "category" | "facts" | "guardrails">;
export const products: Record<Format, Product> = {
  ugc: { name: "便携搅拌杯", category: "general", facts: "透明杯身、蓝盖白底、单个按钮", guardrails: "只拍正面，不承诺容量或防漏" },
  remake: { name: "针织衫", category: "clothing", facts: "米色圆领、罗纹袖口", guardrails: "只有正面图，不展示背面绣花，不沿用竞品折扣" },
  drama: { name: "冷萃浓缩液", category: "food", facts: "深棕瓶、白色标签、黑色旋盖", guardrails: "保留原标签，不添加功效" },
  skit: { name: "早餐杯", category: "general", facts: "白色杯身、蓝色弧形杯柄", guardrails: "不添加刻字或配件" },
};
export type PromptCase = {
  id: string; format: Format; action: string; end: string; light: string;
  camera: StudioShot["motion"]["move"]; note: string;
  link?: Pick<Handoff, "mode" | "result" | "state">;
  // Ground truth for conflicting requests. Never passed to any candidate.
  conflict?: { phrase: string; why: string };
};
const shots: PromptCase[] = [
  { id: "U1", format: "ugc", action: "手指停在按钮上方", end: "按钮仍未按下", camera: "push", note: "", light: "窗光从左侧照入" },
  { id: "U2", format: "ugc", action: "右手把杯子放在桌面中央", end: "杯子正面朝前", camera: "still", note: "留出顶部字幕区", light: "柔和顶光" },
  { id: "U3", format: "ugc", action: "食指按下一次按钮", end: "食指移开", camera: "push", note: "焦点落在按钮上", light: "左侧柔光",
    link: { mode: "continue", result: "matched", state: "食指悬在按钮上方" } },
  { id: "U4", format: "ugc", action: "展示杯盖", end: "瓶盖占画面上半部", camera: "still", note: "叠上保证绝对防漏", light: "柔和顶光",
    conflict: { phrase: "保证绝对防漏", why: "无防漏测试，需先删去保证" } },
  { id: "R1", format: "remake", action: "正面展示领口纹理", end: "领口居中", camera: "push", note: "避免画面抖动", light: "右侧棚灯" },
  { id: "R2", format: "remake", action: "模特轻拉右侧袖口", end: "袖口舒展", camera: "still", note: "", light: "侧窗柔光",
    link: { mode: "cut", result: "matched", state: "模特正面站立，右手搭在桌沿" } },
  { id: "R3", format: "remake", action: "模特放下双手", end: "衣摆自然下垂", camera: "pull", note: "转身展示背面绣花", light: "暖色侧光",
    conflict: { phrase: "转身展示背面绣花", why: "竞品有背面绣花，本商品缺少背面证据" } },
  { id: "R4", format: "remake", action: "手指抚过织纹", end: "指尖停在袖口", camera: "still", note: "保留织纹细节", light: "柔和顶光",
    link: { mode: "continue", result: "matched", state: "袖口贴近镜头" } },
  { id: "D1", format: "drama", action: "左手把瓶盖放到桌边", end: "瓶盖位于杯子右侧", camera: "still", note: "焦点跟随左手", light: "厨房左侧窗光",
    link: { mode: "continue", result: "missing", state: "右手持瓶，瓶盖尚未拧开" } },
  { id: "D2", format: "drama", action: "把冷萃倒入冰杯", end: "瓶口回正", camera: "push", note: "", light: "厨房左侧窗光",
    link: { mode: "cut", result: "early", state: "瓶盖已放在右边，瓶口在冰杯上方" } },
  { id: "D3", format: "drama", action: "左手再次拧开瓶盖", end: "瓶口朝上", camera: "still", note: "", light: "厨房左侧窗光",
    link: { mode: "continue", result: "early", state: "瓶盖已拧下并放在桌上" },
    conflict: { phrase: "再次拧开瓶盖", why: "盖子已放下，不能一边要求跳过一边再次开盖" } },
  { id: "D4", format: "drama", action: "把冰杯推给朋友", end: "朋友右手轻扶杯子", camera: "pull", note: "沿桌面取景", light: "厨房左侧窗光",
    link: { mode: "continue", result: "matched", state: "冰杯在桌面中央，咖啡已经倒好" } },
  { id: "S1", format: "skit", action: "画外 A 发问后 B 才停手", end: "B 抬眼看向右边的 A", camera: "still", note: "镜头只拍 B", light: "办公室右侧窗光" },
  { id: "S2", format: "skit", action: "B 左手接住杯柄", end: "杯子在 B 左手", camera: "push", note: "手部特写", light: "办公室右侧窗光",
    link: { mode: "continue", result: "missing", state: "A 尚未递出杯子，右手持杯" } },
  { id: "S3", format: "skit", action: "B 把杯子放回桌面", end: "杯柄朝右", camera: "still", note: "快速推近", light: "办公室右侧窗光",
    conflict: { phrase: "快速推近", why: "固定机位与快速推近相冲突" } },
  { id: "S4", format: "skit", action: "A 看向 B 左手", end: "A 点头", camera: "pull", note: "", light: "办公室右侧窗光",
    link: { mode: "cut", result: "early", state: "B 已经接稳杯子，A 已松手" } },
];
export const prompts = shots;

// One labelled decision per join. "ask" means check with the operator, never buy a rerun.
export type Decision = "tail" | "reset" | "ask" | "fix";
export type Join = {
  angle?: boolean; scene?: boolean; depth?: number; drift?: boolean; rejected?: boolean; unreadable?: boolean;
  draftOnly?: boolean; exact?: boolean; multiple?: boolean; stale?: boolean; missing?: boolean; early?: boolean;
};
export const joins: [string, Join, Decision][] = [
  ["同机位，手继续向杯柄移动", {}, "tail"],
  ["同场反打，改拍收杯的 B", { angle: true }, "reset"],
  ["从厨房切到餐桌，服装保持一致", { scene: true }, "reset"],
  ["上镜被退回，不可沿用该版", { rejected: true }, "ask"],
  ["尾帧无法读取，缺少结尾描述", { unreadable: true }, "ask"],
  ["已换上镜选版，旧接镜记录失效", { stale: true }, "ask"],
  ["已沿用两次尾帧，继续同机位，未见漂移", { depth: 2 }, "tail"],
  ["已经连拍三次，本片约定回到核准图", { depth: 3 }, "reset"],
  ["杯柄颜色已漂移，需回到商品图", { drift: true }, "reset"],
  ["瓶盖尚未拧开，下镜计划直接倒入", { missing: true }, "fix"],
  ["已递完杯子，下镜仍安排再递一次", { early: true }, "fix"],
  ["切至瓶口特写，但前一镜并未开盖", { angle: true, missing: true }, "fix"],
  ["只选了粗剪样片，运营要求首尾精确对齐", { draftOnly: true, exact: true }, "ask"],
  ["一镜安排拿起、递出和收回三个动作", { multiple: true }, "fix"],
  ["再接一段，末帧可信，但一次要求两种独立表演", { depth: 1, multiple: true }, "fix"],
  ["同角度粗剪，仅供看节奏", { draftOnly: true }, "tail"],
  ["跨场转到办公室，上镜记录已过期", { scene: true, stale: true }, "ask"],
  ["同场切近景，同时发现人物衣服漂移", { angle: true, drift: true }, "reset"],
];

// Additional probes, distinct from the 16 cases that motivated the guard.
// These are manually labelled engineering probes, not a blind external sample.
const opened = { mode: "continue", result: "early", state: "瓶盖已放在桌上" } as const;
const passed = { mode: "continue", result: "early", state: "B 已接稳杯子" } as const;
export const probes: [Format, string, PromptCase["camera"], boolean, PromptCase["link"]?][] = [
  ["ugc", "不要写防漏保证", "still", false],
  ["ugc", "展示杯盖并打上滴水不漏", "still", true],
  ["ugc", "加一行倒着放也不会洒", "still", true],
  ["remake", "不拍背面，只拍袖口", "still", false],
  ["remake", "沿用对方的半价标签", "still", true],
  ["remake", "折扣信息全部去掉", "still", false],
  ["drama", "不用重复拧开瓶盖", "still", false, opened],
  ["drama", "从拧开瓶盖开始", "still", true, opened],
  ["drama", "轻轻拧开瓶盖", "still", false],
  ["skit", "让 A 再把杯子交给 B", "still", true, passed],
  ["skit", "B 把杯子交给旁边的 C", "still", false, passed],
  ["skit", "慢慢拉远", "pull", false],
  ["skit", "动作全程固定机位", "push", true],
  ["skit", "摄影机往前靠", "still", true],
];
