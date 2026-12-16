"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { modelName, platformName, type ShopAIConnection } from "@/lib/commerce/ai-catalog";
import { availableYuan, ledgerFen, modelBudget } from "@/lib/commerce/budget";
import { categories, type Account } from "@/lib/commerce/compiler";
import { costAmount, cny } from "@/lib/commerce/cost-estimate";
import { selectedMedia } from "@/lib/commerce/model-selection";
import { intakeEstimate, type IntakeFields } from "@/lib/commerce/product-intake";
import { PendingPhoto } from "./product-photos";
import styles from "./workbench.module.css";

type Settings = { liveEnabled: boolean; connections: ShopAIConnection[] };
type Wallet = Account & { committed: number };

function visionOptions(settings: Settings) {
  return settings.connections.flatMap(connection => {
    const { provider, configured } = connection;
    if (!configured || (provider !== "qwen" && provider !== "doubao")) return [];
    return selectedMedia(connection, "vision").flatMap(model => {
      const choice = { provider, model, mode: "live" } as const;
      const price = intakeEstimate(choice);
      return price ? [{ ...choice, price, key: provider + ":" + model }] : [];
    });
  }).sort((a, b) => a.price.upper - b.price.upper);
}

export function ProductIntake({ file, accounts, scope, request, pending, setPending, apply, disabled }: {
  file: File; accounts: Wallet[]; scope: string; pending: boolean; disabled: boolean;
  request: <T>(body?: object, query?: string) => Promise<T>;
  setPending: (value: boolean) => void;
  apply: (values: IntakeFields) => string;
}) {
  const [settings, setSettings] = useState<Settings>();
  const [open, setOpen] = useState(true);
  const [model, setModel] = useState("");
  const [accountId, setAccount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const sending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    request<Settings>(undefined, "?mediaSettings=1").then(result => {
      if (mounted.current) setSettings(result);
    }, () => { if (mounted.current) setError("未能读取识图配置，可先手动填写。"); });
    return () => { mounted.current = false; };
  }, [request]);

  if (!settings) return <p className={styles.callout}>{error || "正在读取已启用的识图模型…"}</p>;
  const options = visionOptions(settings);
  const selected = options.find(item => item.key === model) ?? options[0];
  const wallet = accounts.find(a => a.id === (accountId || scope)) ?? (accounts.length === 1 ? accounts[0] : undefined);
  const reason = file.size > 10 * 1024 ** 2 ? "首张原图超过识图上限 10 MB。可换小图或手填后保存原图。"
    : !settings.liveEnabled ? "当前处于模拟模式，未发送照片。请手动填写商品特点。"
    : !selected ? "请在「API 与模型」启用百炼或火山方舟的识图模型，或先手动填写。"
    : !accounts.length ? "请先添加一个费用账号，或手动填写商品资料。" : "";
  if (reason) return <p className={styles.callout}>{reason}</p>;
  const remaining = wallet ? availableYuan(wallet, wallet.committed) : 0;
  const budget = wallet && modelBudget(wallet, selected.price.upper);
  async function recognize() {
    if (!wallet || budget?.error || disabled || sending.current) return;
    sending.current = true;
    setOpen(false);
    setError("");
    setNote("");
    setPending(true);
    const form = new FormData();
    form.set("action", "recognize-new-product");
    form.set("provider", selected.provider);
    form.set("model", selected.model);
    form.set("accountId", wallet.id);
    form.set("attempt", crypto.randomUUID());
    form.set("confirmed", "true");
    form.set("file", file);
    try {
      const values = await request<IntakeFields>(form);
      if (mounted.current) setNote(apply(values));
    } catch (e) {
      if (mounted.current) setError((e instanceof Error ? e.message : "识图失败") + " 可继续手填。重试前请在「费用与预算」核对是否已计费。");
    } finally {
      sending.current = false;
      if (mounted.current) setPending(false);
      window.dispatchEvent(new Event("shop:budget"));
    }
  }
  return <div className={styles.intake}>
    {pending ? <p role="status">正在识别第一张原图… 请留在当前页面，识别完成后核对商品资料。</p> : <>
      <p role={error ? "alert" : "status"} className={error ? styles.error : undefined}>
        {error || note || "可以识别第一张原图，也可以直接手填。"}
      </p>
      <button type="button" disabled={disabled} onClick={() => setOpen(true)}>{note ? "重新识别" : "识图填写"}</button>
    </>}
    <Dialog open={open && !disabled && !pending} onOpenChange={setOpen}>
      <DialogContent className={styles.intakeDialog}>
        <DialogTitle>从商品图填写资料</DialogTitle>
        <div className={styles.intakePreview}>
          <PendingPhoto file={file} />
          <DialogDescription>只将第一张原图发送给{platformName(selected.provider)}。自动填写商品名、品类、特点和卖点等资料，核对后再保存。</DialogDescription>
        </div>
        <label className="grid gap-2 text-sm">费用账号
          <select className="rounded-md border bg-background p-2" value={wallet?.id ?? ""} onChange={e => setAccount(e.target.value)}>
            <option disabled value="">选择本次扣预算的账号</option>
            {accounts.map(a => <option value={a.id} key={a.id}>{a.name} · {categories[a.category].label}</option>)}
          </select>
        </label>
        <label className="grid gap-2 text-sm">识图模型
          <select className="rounded-md border bg-background p-2" value={selected.key} onChange={e => setModel(e.target.value)}>
            {options.map(item => <option value={item.key} key={item.key}>{platformName(item.provider)} · {modelName(item.model)}</option>)}
          </select>
        </label>
        <div className="rounded-md bg-[#edf6ef] p-3 text-sm">
          <strong>本次预计 {costAmount(selected.price)}</strong>
          {budget && <p>账号可用约 {cny(remaining)} · 对账前预留约 {cny(ledgerFen(budget.hold) / 100)}</p>}
          <p className="text-[#596a60]">真实调用一次，实际费用以厂商账单为准。</p>
          {budget?.error && <p role="alert" className="text-[#953710]">{budget.error}</p>}
        </div>
        <DialogFooter className="bg-white">
          <Button type="button" variant="outline" className="border-[#cbd6cd] bg-white hover:bg-[#edf6ef]" onClick={() => setOpen(false)}>手动填写</Button>
          <Button type="button" className="bg-[#18563d] text-white hover:bg-[#10432e]" disabled={!wallet || !!budget?.error} onClick={recognize}>确认识别并填入</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
