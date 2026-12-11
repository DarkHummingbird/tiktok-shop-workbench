"use client";

import { costAmount, type CostEstimate } from "@/lib/commerce/cost-estimate";
import { useEffect, useState } from "react";
import type { ShopAIConnection } from "@/lib/commerce/ai-catalog";
import { mediaModels, videoCapability, type MediaChoice, type MediaProvider, type MediaUse } from "@/lib/commerce/media-catalog";
import styles from "./workbench.module.css";

type MediaSettings = { liveEnabled: boolean; connections: ShopAIConnection[] };

export function MediaModelSelect({ use, label, value, change, disabled, request }: {
  use: MediaUse; label: string; value?: MediaChoice; change: (value?: MediaChoice) => void; disabled?: boolean;
  request: <T>(body?: object, query?: string) => Promise<T>;
}) {
  const [settings, setSettings] = useState<MediaSettings>();
  useEffect(() => {
    let active = true;
    request<MediaSettings>(undefined, "?mediaSettings=1").then(result => {
      if (active) setSettings(result);
    }, () => {});
    return () => { active = false; };
  }, [request]);
  const mode = value?.mode ?? "fixture";
  const modelId = value ? value.provider + ":" + value.model : "";
  const supported = value && (mediaModels[value.provider][use] as readonly string[]).includes(value.model);
  const configuredProviders = (Object.keys(mediaModels) as MediaProvider[]).filter(provider =>
    settings?.connections.some(item => item.provider === provider && item.configured));
  const availableProviders = configuredProviders.filter(provider => mediaModels[provider][use].length > 0);
  const connection = settings?.connections.find(item => item.provider === value?.provider);
  useEffect(() => {
    if (value && settings && !settings.connections.some(item => item.provider === value.provider && item.configured)) change(undefined);
  }, [settings, value, change]);
  const requiresWorkspace = value && use === "video" && videoCapability(value).requiresWorkspace;
  const liveAvailable = settings?.liveEnabled && connection?.configured && (!requiresWorkspace || Boolean(connection.workspace));

  return <div className={styles.form}>
    <label className={styles.field}>{label}
      <select aria-label={label} disabled={disabled} value={supported ? modelId : ""} onChange={event => {
        if (!event.target.value) return change();
        const [provider, model] = event.target.value.split(":") as [MediaProvider, string];
        change({ provider, model, mode: provider === value?.provider ? mode : "fixture" });
      }}>
        <option value="">本地模拟（不选厂商）</option>
        {availableProviders.map(provider =>
          <optgroup key={provider} label={mediaModels[provider].name}>
            {mediaModels[provider][use].map(model => <option key={model} value={provider + ":" + model}>{model}</option>)}
          </optgroup>)}
      </select>
    </label>
    {value && supported && <label className={styles.field}>{label}模式
      <select aria-label={label + "模式"} value={mode} disabled={disabled} onChange={event => {
        change({ ...value, mode: event.target.value === "live" ? "live" : "fixture" });
      }}>
        <option value="fixture">模拟供应商回包 · 不计费</option>
        {liveAvailable && <option value="live">真实 API · 逐次确认</option>}
      </select>
    </label>}
    {requiresWorkspace && !connection?.workspace && <p>HappyWan 真实调用需先在「API 与模型」保存百炼业务空间 ID；模拟回包不受影响。</p>}
    {settings && availableProviders.length === 0 && <p>当前未配置厂商 API Key，仅可使用本地模拟。配置后才会显示对应厂商型号。</p>}
  </div>;
}

export function confirmMedia(...operations: { choice?: MediaChoice; estimate?: CostEstimate }[]) {
  const live = operations.filter(operation => operation.choice?.mode === "live");
  return !live.length || window.confirm(`将向所选厂商发送素材与提示词。人民币预估：${live.map(item => item.choice!.model + " " + costAmount(item.estimate) + (item.estimate ? `\n${item.estimate.basis}` : "")).join("\n\n")}。\n\n实际提交以本次确认为准，账单以厂商为准。继续？`);
}
