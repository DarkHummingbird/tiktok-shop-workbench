import type { Category } from "@/lib/commerce/compiler";

// Manual choices only. Nothing in this list is evidence about an uploaded image.
export const factGuides = {
  clothing: {
    options: ["蓝色", "黑色", "白色", "纯色", "长袖", "短袖", "套头款", "连帽", "两根抽绳", "前置大口袋", "罗纹袖口", "罗纹下摆", "正面拉链", "两侧有口袋"],
    example: "蓝色连帽卫衣，正面有大口袋。",
    hint: "看颜色、袖长和口袋。不知道面料、尺码就先不写。",
    restriction: "只拍正面，不说纯棉或保暖效果",
  },
  food: {
    options: ["袋装", "盒装", "瓶装", "易拉罐", "独立小袋", "透明开窗", "包装上有标签", "圆形饼干", "表面有深色颗粒"],
    example: "袋装曲奇，透过包装开窗能看到圆形饼干。",
    hint: "看包装和食物外形。配料、过敏原和净含量要按标签填写。",
    restriction: "不说零糖、低脂或其他未经核实的营养信息",
  },
  general: {
    options: ["白色", "浅绿色", "长方形", "圆柱形", "盒装", "顶部开口", "顶部露出纸巾", "有杯盖", "带提环", "带把手", "透明外壳"],
    example: "浅绿色杯子，杯盖上有提环。",
    hint: "看形状、颜色和部件。容量、材质或性能不确定就先不写。",
    restriction: "只展示外观，不演示防水或抗摔",
  },
} satisfies Record<Category, { options: string[]; example: string; hint: string; restriction: string }>;

export const factLimit = 1400;

// Match whole choices only. For example, “蓝色” must not match “浅蓝色”.
export function factChoice(text: string, option: string) {
  const parts = text.split(/([，,、；;。\n])/);
  const index = parts.findIndex((part, i) => i % 2 === 0 && part.trim() === option);
  if (index < 0) {
    const separator = !text.trim() || /[，,、；;。\n]\s*$/.test(text) ? "" : "，";
    return { selected: false, next: text + separator + option };
  }
  if (index > 0 && parts[index - 1] === "，") parts.splice(index - 1, 2);
  else parts.splice(index, 2);
  return { selected: true, next: parts.join("") };
}
