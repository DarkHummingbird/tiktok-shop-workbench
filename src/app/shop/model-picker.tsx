"use client";

import { useRef, useState } from "react";
import { ArrowRight, Check, Minus } from "lucide-react";
import { modelName, type DirectoryRates, type ShopAIModels, type ShopAIProvider } from "@/lib/commerce/ai-catalog";
import { builtInTextRate, imageEstimate, videoEstimate } from "@/lib/commerce/cost-estimate";
import { directoryRate, modelUses, presetModels, useLabel } from "@/lib/commerce/model-selection";
import { videoCapability } from "@/lib/commerce/media-catalog";
import styles from "./workbench.module.css";

function priceHint(provider: ShopAIProvider, model: string, rates?: DirectoryRates) {
  if (provider === "doubao" || provider === "qwen") {
    const rate = directoryRate(provider, model, rates) ?? builtInTextRate(provider, model);
    if (rate) return (rate.directoryDate ? "目录最高价" : "参考价") +
      " · 每百万 Token 输入 ¥" + rate.input + " / 输出 ¥" + rate.output;
  }
  if (provider !== "doubao") return "";
  const choice = { provider, model, mode: "fixture" } as const;
  const uses = modelUses(provider, model);
  if (uses.includes("image")) return "1 张参考图 · 约 ¥" + imageEstimate(choice, 1, 1, 1024, 1024).upper.toFixed(2) + "/张";
  if (uses.includes("video")) {
    const quote = videoEstimate(choice, { seconds: 5, resolution: "720p" });
    return "720p 5 秒 · 约 ¥" + ((quote.lower + quote.upper) / 2).toFixed(2) + " · 最高 " + videoCapability(choice).resolutions.at(-1);
  }
  return "";
}

export function ModelPicker({ provider, catalog, rates, selected, onChange, disabled, customId }: {
  provider: ShopAIProvider; catalog?: ShopAIModels; selected: string[]; onChange: (ids: string[]) => void;
  disabled: boolean; rates?: DirectoryRates; customId?: string;
}) {
  const rightList = useRef<HTMLDivElement>(null);
  const [filter,setFilter] = useState("");
  const [use,setUse] = useState("");
  const [showPresets,setShowPresets] = useState(false);
  const account = catalog?.source === "account" ? catalog.models : undefined;
  const fromAccount = !!account && !showPresets;
  const list = fromAccount ? account : [...new Set([...presetModels(provider), ...(customId ? [customId] : [])])];
  function uses(id: string) {
    const result = modelUses(provider, id, rates);
    return !result.length && customId === id ? ["text" as const] : result;
  }
  function directoryUse(id: string) {
    const domain = catalog?.domains?.[id];
    switch (domain) {
      case "VideoGeneration": return "video";
      case "ImageGeneration": return "image";
      case "LLM": case "VLM": return "text";
    }
  }
  // Match both public names like 2.6 and vendor IDs like 2-6.
  const normalize = (value: string) => value.toLowerCase().replace(/[ ._-]+/g, "");
  const query = normalize(filter.trim());
  const rows = list.filter(id => (!use || uses(id).some(item => item === use) || directoryUse(id) === use) &&
    normalize(id + " " + modelName(id)).includes(query))
    .sort((a,b) => Number(!!uses(b).length) - Number(!!uses(a).length));
  function row(id: string, right: boolean) {
    const kinds = uses(id);
    const added = selected.includes(id);
    const title = modelName(id);
    const hint = priceHint(provider, id, rates);
    const category = directoryUse(id);
    const description = kinds.length ? kinds.map(type => useLabel[type]).join(" / ")
      : category === "text" ? "文字 · 暂无适用的文字报价"
      : (category ? useLabel[category] + " · " : "") + "工作台暂不支持此接口";
    const Icon = right ? Minus : added ? Check : ArrowRight;
    const hidden = account && !account.includes(id);
    const action = right ? "移除" : added ? "已添加" : kinds.length ? "添加" : "暂未适配";
    return <button type="button" key={id} aria-label={action + " " + title}
      disabled={disabled || !right && (added || !kinds.length)}
      className={styles.modelRow} onClick={() => {
        onChange(right ? selected.filter(v => v !== id) : [...selected,id]);
        if (!right && typeof requestAnimationFrame === "function") requestAnimationFrame(() => {
          const list = rightList.current;
          if (list) list.scrollTop = list.scrollHeight;
        });
      }}>
      <span><strong>{title}</strong> <small>{description}</small>
        {id !== title && <small>{id}</small>}
        {hint && <small>{hint}</small>}
        {hidden && <small className={styles.modelWarning}>账号目录未列出，请核对权限</small>}
      </span>
      {(right || kinds.length > 0) && <Icon size={17} aria-hidden="true" />}
    </button>;
  }
  return <div className={styles.modelPicker}>
    <section aria-label="模型目录">
      <header><strong>{fromAccount ? "账号可见" : "工作台预设"} · {list.length}</strong>
        {account && <button type="button" onClick={() => setShowPresets(!showPresets)}>{fromAccount ? "查看预设" : "返回账号目录"}</button>}
      </header>
      <div className={styles.modelSearch}>
        <label className={styles.field}><input type="search" aria-label="搜索模型" placeholder="搜索名称或模型 ID"
          value={filter} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} onChange={e => setFilter(e.target.value)} /></label>
        <label className={styles.field}><select aria-label="筛选用途" value={use} onChange={e => setUse(e.target.value)}>
          <option value="">全部用途</option>
          {Object.entries(useLabel).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>
      <div className={styles.modelList}>
        {rows.map(id => row(id,false))}
        {!rows.length && <p>{list.length ? "没有匹配项，试试其他名称或用途。" : "账号未返回模型，原选择已保留。"}</p>}
      </div>
    </section>
    <section aria-label="工作台已选">
      <header><strong>工作台已选 · {selected.length}</strong><small>点击移除</small></header>
      <div ref={rightList} className={styles.modelList}>
        {selected.map(id => row(id,true))}
        {!selected.length && <p>点击左侧模型添加。保存后，制作时只显示已选且适合当前用途的型号。</p>}
      </div>
    </section>
  </div>;
}
