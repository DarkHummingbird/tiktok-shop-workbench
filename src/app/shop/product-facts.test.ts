import { describe, expect, it } from "vitest";
import { factChoice, factGuides } from "./product-facts";

describe("商品特点手动点选", () => {
  it("不预选任何特点，点选后可以逐项取消", () => {
    for (const { options } of Object.values(factGuides)) {
      let text = "";
      for (const option of options) {
        expect(factChoice(text, option).selected).toBe(false);
        text = factChoice(text, option).next;
      }
      expect(text).toBe(options.join("，"));
      for (const option of options) text = factChoice(text, option).next;
      expect(text).toBe("");
    }
  });
  it("取消中间选项保留其他内容", () => {
    expect(factChoice("手写信息，连帽，长袖", "连帽")).toEqual({ selected: true, next: "手写信息，长袖" });
  });
  it("不把手写内容中的局部词语当作点选项", () => {
    const original = "浅蓝色卫衣\n没有前置大口袋";
    const added = factChoice(original, "蓝色");
    expect(added.selected).toBe(false);
    expect(factChoice(added.next, "蓝色").next).toBe(original);
    expect(factChoice(original, "前置大口袋").selected).toBe(false);
  });
  it("保留手写标点和换行", () => {
    for (const end of ["。", "\n", "；"]) {
      const text = "帽子有抽绳" + end;
      const added = factChoice(text, "长袖");
      expect(added.next).toBe(text + "长袖");
      expect(factChoice(added.next, "长袖").next).toBe(text);
    }
  });
});
