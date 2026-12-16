"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { assetLabel, categories, formats, type Account, type Asset, type Dossier } from "@/lib/commerce/compiler";
import { assetTags, categoryBrief, plannerSelection, referenceBeats } from "@/lib/commerce/planning";
import { analyzeComments } from "@/lib/commerce/operations";
import type { operationsData } from "@/lib/commerce/operations-store";
import type { Job } from "@/lib/commerce/store";
import type { Production } from "@/lib/commerce/storyboard";
import { CompetitorReview } from "./visual-review";
import styles from "./workbench.module.css";

type Props = {
  accounts: Account[]; dossiers: Dossier[]; assets: Asset[];
  request: <T>(body?: object | FormData, query?: string) => Promise<T>;
  addAccount: () => void;
  addProduct: (accountId: string) => void;
  uploadOriginal: (skuId: string) => void;
  open: (id: string) => void;
  review: (id: string) => Promise<void>;
  syncAccount: (id: string) => void;
  idea?: { skuId: string; accountId?: string; hook: string; refs?: string[] };
};

export function CreativePlanner({ accounts, dossiers, assets, request, open, review, idea, syncAccount, addAccount, addProduct, uploadOriginal }: Props) {
  const initialProduct = dossiers.find(item => item.id === idea?.skuId);
  const firstAccount = idea?.accountId ?? accounts.find(account => account.category === initialProduct?.category)?.id ?? accounts[0]?.id ?? "";
  const [accountId, setAccountId] = useState(firstAccount);
  const [skuId, setSkuId] = useState(idea?.skuId ?? "");
  const [angle, setAngle] = useState(idea?.hook ?? "");
  const [selection, setRefs] = useState<string[] | undefined>(idea?.refs);
  const resultsPanel = useRef<HTMLElement>(null);
  const [ids, setIds] = useState<string[]>();
  const referencePlayer = useRef<HTMLVideoElement>(null);
  const [cuts, setCuts] = useState<number[]>([]);
  const [results, setResults] = useState<Production[]>([]);
  const [history, setHistory] = useState<Production[]>([]);
  const [research, setResearch] = useState<ReturnType<typeof operationsData>["research"]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const account = accounts.find(item => item.id === accountId);
  const products = dossiers.filter(item => item.category === account?.category);
  const dossier = products.find(item => item.id === skuId);
  const available = assets.filter(asset => dossier && (!asset.skuId || asset.skuId === skuId) && asset.role !== "voiceover");
  const { products: productImages, chosen, refs } = plannerSelection(available, skuId, selection);
  const rank = (item: Asset) => item.role === "product" ? 0 : item.id === account?.profile?.presenterAssetId ? 1 : item.skuId ? 2 : 3;
  const pacing = chosen.find(asset => asset.role === "pacing");
  const brief = dossier && categoryBrief(dossier);
  const comments = dossier ? analyzeComments(research.find(item => item.skuId === dossier.id)?.comments ?? "") : undefined;
  useEffect(() => {
    request<ReturnType<typeof operationsData>>(undefined, "?operations=1")
      .then(data => setResearch(data.research), failure => setError(failure.message));
    request<Production[]>(undefined, "?drafts=1")
      .then(data => setHistory(data.filter(draft => draft.creative?.groupId)), failure => setError(failure.message));
  }, [request]);

  const groupIds = [...new Set(history.filter(item => item.skuId === skuId && item.accountId === accountId)
    .map(item => item.creative!.groupId!))];

  function showResults(items: Production[]) {
    setResults(items);
    if (items.length) requestAnimationFrame(() => resultsPanel.current?.scrollIntoView({ block: "nearest" }));
  }

  function reset() { setResults([]); setIds(undefined); }

  async function perform(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await work(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "策划未完成"); }
    finally { setBusy(false); }
  }

  return <div className={styles.production}>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <section className={styles.panel}>
      <h2>围绕一个商品策划三套视频</h2>
      <p>选择商品图，结合商品事实或买家评论建立三套草稿。保存后可在「视频项目」分别修改。</p>
      {!account ? <button className={styles.primary} onClick={addAccount}>去账号设置</button> : <>
        <div className={styles.form}>
          <label className={styles.field}>策划账号<select aria-label="策划账号" value={accountId} disabled={busy} onChange={event => {
            syncAccount(event.target.value); setAccountId(event.target.value); setSkuId(""); setRefs(undefined); setCuts([]); setAngle(""); reset();
          }}>{accounts.map(item => <option key={item.id} value={item.id}>{item.name} · {categories[item.category].label}</option>)}</select></label>
          {products.length > 0 && <label className={styles.field}>策划商品<select aria-label="策划商品" value={dossier?.id ?? ""} disabled={busy} onChange={event => {
            setSkuId(event.target.value); setRefs(undefined); setCuts([]); setAngle(""); reset();
          }}><option value="">选择 SKU</option>{products.map(item =>
            <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</select></label>}
        </div>
        {skuId && !dossier && <p className={styles.callout}>带入的商品与当前账号品类不匹配。请添加同品类账号，或另选商品。</p>}
        {!products.length && <div className={styles.actions}>
          <p>「{account.name}」还没有可用的{categories[account.category].label}商品。</p>
          <button onClick={() => addProduct(account.id)}>去添加商品</button>
        </div>}
      </>}
      {dossier && brief && <div className={styles.grid}>
        <div className={styles.stack}>
          <h3>商品证据</h3><p>{dossier.facts}</p>
          {dossier.evidence && <p>卖点依据 · {brief.proof}</p>}
          {dossier.claims && <p>{dossier.evidence ? `可用卖点 · ${dossier.claims}` : "该 SKU 的卖点还缺依据，策划仅使用商品事实与可见演示。"}</p>}
          <h3>品类镜头板</h3><ol>{brief.shots.map(item => <li key={item}>{item}</li>)}</ol>
          <h3>评论线索</h3>
          {comments?.topics.length ? comments.topics.map(topic => <details key={topic.name}>
            <summary>{topic.name} · {topic.count} 条</summary>
            <ul>{topic.examples.map(line => <li key={line}>{line}</li>)}</ul>
            <button disabled={busy} onClick={() => { setAngle(topic.hook); reset(); }}>用这个购买疑问</button>
          </details>) : <p>可在「运营分析」录入评论。本次策划也可直接使用商品事实。</p>}
        </div>
        <div className={styles.stack}>
          <h3>选择参考素材 · 已选 {chosen.length} / 8</h3>
          <p>{chosen.some(item => item.role === "product") ? "已选商品图，可以按需添加人物、场景或一条节奏视频。"
            : chosen.length === 8 ? "已选满，请取消一项再选择本商品的图片。" : "至少选一张本商品的原图或已审核主图。节奏视频最多一条。"}</p>
          {!productImages.length && <button type="button" disabled={busy} onClick={() => { syncAccount(accountId); uploadOriginal(dossier.id); }}>去素材库补原图</button>}
          <div className={`${styles.references} ${styles.plannerRefs}`}>{available.sort((a,b) => rank(a) - rank(b)).map(asset => <label key={asset.id}>
            <input type="checkbox" checked={refs.includes(asset.id)}
              disabled={busy || (!refs.includes(asset.id) && (chosen.length >= 8 || asset.role === "pacing" && Boolean(pacing)))}
              onChange={event => {
                setRefs(event.target.checked ? [...refs, asset.id] : refs.filter(id => id !== asset.id));
                if (asset.role === "pacing") setCuts([]);
                reset();
              }} />
            {asset.mime.startsWith("image/") && <Image unoptimized src={"/api/shop?asset=" + asset.id} alt="" width={48} height={48} />}
            <span>{asset.name}<small>{assetLabel(asset)} · {asset.skuId ? dossier.sku : "共享"}{asset.tag && ` · ${assetTags[asset.tag]}`}</small></span>
            {asset.id === account?.profile?.presenterAssetId && <strong className={styles.badge}>常用角色</strong>}
          </label>)}</div>
          {pacing && <>
            <video ref={referencePlayer} className={styles.referenceVideo} aria-label="策划参考片" controls preload="metadata" src={`/api/shop?asset=${pacing.id}`} />
            <button disabled={busy} onClick={() => void perform(async () => {
              setCuts(await request<number[]>({ action: "reference-cuts", id: pacing.id })); reset();
            })}>检测参考片并划分镜头区间</button>
            <CompetitorReview key={pacing.id} assetId={pacing.id} request={request}
              onCuts={values => { setCuts(values); reset(); }} onSeek={time => {
                if (referencePlayer.current) referencePlayer.current.currentTime = time;
              }} />
            <ol>{referenceBeats(cuts, pacing.duration ?? 15).slice(0,12).map(beat => <li key={beat.start}>
              {beat.start.toFixed(2)}–{beat.end.toFixed(2)} 秒 · {beat.length.toFixed(2)} 秒
            </li>)}</ol>
          </>}
          <label className={styles.field}>本轮创意方向<textarea maxLength={240} value={angle} disabled={busy}
            onChange={event => { setAngle(event.target.value); reset(); }} placeholder="可留空使用评论首要主题或品类策略" /></label>
          <p>{pacing ? "本轮将建立实拍演示、场景短剧和参考结构复刻。" : "本轮将建立实拍演示、场景短剧和双人趣味对话。选择节奏视频可将第三套换成参考结构复刻。"}</p>
          {results.length > 0 && ids ? <button type="button" onClick={() => resultsPanel.current?.scrollIntoView({ block: "nearest" })}>查看已建立的草稿</button>
          : <button className={styles.primary} disabled={busy || !chosen.some(asset => asset.role === "product")}
            onClick={() => void perform(async () => {
              const projectIds = ids ?? Array.from({ length: 3 }, () => crypto.randomUUID());
              setIds(projectIds);
              const saved = await request<Production[]>({ action: "creative-projects", ids: projectIds, accountId, skuId,
                refs, cuts, angle });
              syncAccount(accountId);
              showResults(saved);
              setHistory(items => [...saved, ...items.filter(item => !projectIds.includes(item.id))]);
            })}>{busy ? "正在策划…" : "建立三套创作草稿"}</button>}
        </div>
      </div>}
    </section>
    {dossier && groupIds.length > 0 && <section className={styles.panel}>
          <label className={styles.field}>已保存的策划批次<select aria-label="已保存的策划批次"
            value={results[0]?.creative?.groupId ?? ""} disabled={busy} onChange={event => {
              showResults(history.filter(item => item.accountId === accountId && item.skuId === skuId && item.creative?.groupId === event.target.value)); setIds(undefined);
            }}><option value="">选择批次</option>{groupIds.map(id => <option key={id} value={id}>{history.find(item => item.id === id)?.title} · {id.slice(0,8)}</option>)}
          </select></label>
    </section>}
    {results.length > 0 && <section ref={resultsPanel} className={styles.panel}>
      <h2>{ids ? "本轮创作草稿" : "已保存的创作草稿"}</h2><div className={styles.playbooks}>{results.map(result => <article className={styles.job} key={result.id}>
        <h3>{result.title}</h3><p>{formats[result.format].label} · {result.shots.length} 镜</p>
        <p>{result.script[0].action}</p>
        <button onClick={() => { syncAccount(result.accountId); open(result.id); }}>打开{formats[result.format].label}草稿</button>
      </article>)}</div>
      <div className={styles.toolbar}><button disabled={busy} className={styles.primary} onClick={() => void perform(async () => {
        let last: Job | undefined;
        for (const result of results) {
          const { draft, previews } = await request<{ draft: Production; previews: string[] }>(undefined, `?draft=${result.id}`);
          for (const shot of draft.shots) {
            if (!previews.includes(shot.id)) await request({ action: "render-shot", id: draft.id, revision: draft.revision, shotId: shot.id });
          }
          last = await request<Job>({ action: "assemble-production", id: draft.id, revision: draft.revision });
          if (last.status === "failed") throw new Error(`${draft.title} 合成失败，可重新执行本批次`);
        }
        if (last) await review(last.id);
      })}>按分镜批量模拟并送审</button></div>
    </section>}
  </div>;
}
