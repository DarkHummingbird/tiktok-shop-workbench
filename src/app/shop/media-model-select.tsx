"use client";

import Image from "next/image";
import type { GenerationPreview } from "@/lib/commerce/generation-preview";
import { cny, costAmount, type CostEstimate } from "@/lib/commerce/cost-estimate";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { modelName, type ShopAIConnection } from "@/lib/commerce/ai-catalog";
import { selectedMedia } from "@/lib/commerce/model-selection";
import { mediaModels, videoCapability, type MediaChoice, type MediaProvider, type MediaUse } from "@/lib/commerce/media-catalog";
import styles from "./workbench.module.css";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type MediaSettings = { liveEnabled: boolean; connections: ShopAIConnection[] };

export function MediaModelSelect({ use, label, value, change, disabled, request, grouped, trial }: {
  trial?: boolean;
  grouped?: boolean;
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
  const connection = settings?.connections.find(item => item.provider === value?.provider);
  const availableProviders = (Object.keys(mediaModels) as MediaProvider[]).flatMap(provider => {
    const item = settings?.connections.find(row => row.provider === provider);
    const models = item?.configured ? selectedMedia(item, use)
      : trial && settings && !settings.connections.some(row => row.configured && row.provider in mediaModels)
        ? mediaModels[provider][use] : [];
    return models.length ? [{ provider, models }] : [];
  });
  const supported = value && availableProviders.some(group => group.provider === value.provider && (group.models as readonly string[]).includes(value.model));
  useEffect(() => {
    if (value && settings && (!supported || value.mode === "live" && !connection?.configured)) change(undefined);
  }, [settings, value, change, supported, connection]);
  const requiresWorkspace = value && use === "video" && videoCapability(value).requiresWorkspace;
  const liveAvailable = settings?.liveEnabled && connection?.configured && (!requiresWorkspace || Boolean(connection.workspace));

  return <div className={grouped ? styles.groupedModel : styles.form}>
    <label className={styles.field}>{label}
      <select aria-label={label} disabled={disabled} value={supported ? modelId : ""} onChange={event => {
        if (!event.target.value) return change();
        const [provider, model] = event.target.value.split(":") as [MediaProvider, string];
        // A different model can change the quote and the credentials it requires.
        change({ provider, model, mode: "fixture" });
      }}>
        <option value="">本地模拟（不选厂商）</option>
        {availableProviders.map(({provider,models}) =>
          <optgroup key={provider} label={mediaModels[provider].name}>
            {models.map(model => <option key={model} value={provider + ":" + model}>{modelName(model)}</option>)}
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
    {settings && availableProviders.length === 0 && <p>尚未启用此用途的模型。可使用本地模拟，或在「API 与模型」中添加。</p>}
  </div>;
}

type MediaOperation = { preview?: GenerationPreview; choice?: MediaChoice; estimate?: CostEstimate };
type Confirm = (...operations: MediaOperation[]) => Promise<boolean>;
const Confirmation = createContext<Confirm>(async () => false);
export const useConfirmMedia = () => useContext(Confirmation);

export function MediaConfirmationProvider({ children }: { children: ReactNode }) {
  const [operations, setOperations] = useState<MediaOperation[]>([]);
  const resolver = useRef<((value: boolean) => void) | undefined>(undefined);
  function finish(value: boolean) {
    resolver.current?.(value);
    resolver.current = undefined;
    setOperations([]);
  }
  const confirm: Confirm = async (...items) => {
    const live = items.filter(item => item.preview || item.choice?.mode === "live");
    if (!live.length) return true;
    return new Promise<boolean>(resolve => {
      resolver.current = resolve;
      setOperations(live);
    });
  };
  const preview = operations[0]?.preview;
  const fixture = operations[0]?.choice?.mode === "fixture";
  return <Confirmation.Provider value={confirm}>{children}
    <Dialog open={operations.length > 0} onOpenChange={open => { if (!open) finish(false); }}>
      <DialogContent className="max-h-[90vh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-2xl">
        <DialogHeader><DialogTitle>{preview ? `第 ${preview.shotNumber} 镜 · 核对${preview.step === "frame" ? "首帧" : "视频"}` : "确认提交真实生成"}</DialogTitle>
          <DialogDescription>{fixture ? "模拟回包 · 本次 ¥0.00，不上传素材。下方显示真实调用的试算价。" : "素材与提示词将发送给下列厂商。请核对本次规格和人民币预估，实际账单以厂商为准。"}</DialogDescription>
        </DialogHeader>
        <div className="min-w-0 space-y-3 overflow-y-auto pr-2">
        <div className="grid gap-3">{operations.map((item, index) => <section key={index} className="rounded-lg border p-3">
          <strong>{item.choice ? mediaModels[item.choice.provider].name : "厂商"} · {item.choice?.model}</strong>
          <p className="mt-1 text-lg font-semibold">{fixture ? "试算 " : "预计 "}{costAmount(item.estimate)}</p>
          <p className="mt-1 text-sm text-muted-foreground">{item.estimate?.basis ?? "暂无可估算的价格信息"}</p>
        </section>)}</div>
        {preview && <div className="grid gap-2 text-sm">
          <strong>{preview.account} · {preview.sku} · {preview.size} · {preview.ratio}</strong>
          {preview.budget && <p>账号已占用约 {cny(preview.budget.committed)} · 剩余约 {cny(preview.budget.available)}</p>}
          {preview.spec && <p>剪辑取 {preview.spec.seconds} 秒 · 请求 {preview.requestSeconds} 秒 · 生成音频关闭，配音另行处理</p>}
          <div className="flex flex-wrap items-center gap-4">
            {preview.spec && <figure>
              <Image unoptimized width={112} height={144} className="h-36 w-28 rounded border object-contain" alt="本次使用的首帧"
                src={`/api/shop?draft=${preview.draftId}&studio=${preview.references[0].id}&step=frame`} />
              <figcaption>首帧 · 发送</figcaption>
            </figure>}
            {!preview.spec && preview.inspection?.images.map((image, index) => <figure key={index}>
              <Image unoptimized className="h-36 w-28 rounded border object-contain" width={112} height={144}
                src={image} alt={`参考图 ${index + 1}`} />
              <figcaption>图 {index + 1} · {index ? "角色定妆" : "画面参考"}</figcaption>
            </figure>)}
            {preview.inspection?.product && <figure>
              <Image unoptimized className="h-36 w-28 rounded border object-contain" width={112} height={144}
                src={preview.inspection.product} alt="对照商品图" />
              <figcaption>商品对照 · 不发送</figcaption>
            </figure>}
            <div className="min-w-0 flex-1 break-all">
              <strong>{preview.spec ? "仅提交一张首帧" : "首帧参考素材"}</strong>
              {preview.references.map((ref,index) => <p key={ref.id}>图 {index + 1} · {ref.label} · {ref.id.slice(0,8)}</p>)}
            </div>
          </div>
          {preview.inspection && <>
            {preview.inspection.notes.map(note => <p key={note} className="rounded border px-3 py-2">{note}</p>)}
            <p>请人工核对商品 · {preview.inspection.checklist.join("、")}</p>
          </>}
          {preview.unused.length > 0 && <details><summary>未直接发送的项目素材（{preview.unused.length}）</summary>{preview.unused.join("、")}</details>}
          <strong>实际请求正文</strong>
          <p className="whitespace-pre-wrap break-words rounded-md bg-muted p-3">{preview.prompt}</p>
        </div>}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => finish(false)}>取消</Button>
          <Button onClick={() => finish(true)}>{fixture ? "确认模拟生成" : "确认提交"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </Confirmation.Provider>;
}
