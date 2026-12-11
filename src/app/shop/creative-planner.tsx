"use client";

import { useEffect, useRef, useState } from "react";
import { categories, formats, roles, type Account, type Asset, type Dossier } from "@/lib/commerce/compiler";
import { assetTags, categoryBrief, referenceBeats } from "@/lib/commerce/planning";
import { analyzeComments } from "@/lib/commerce/operations";
import type { operationsData } from "@/lib/commerce/operations-store";
import type { Job } from "@/lib/commerce/store";
import type { Production } from "@/lib/commerce/storyboard";
import { CompetitorReview } from "./visual-review";
import styles from "./workbench.module.css";

type Props = {
  accounts: Account[]; dossiers: Dossier[]; assets: Asset[];
  request: <T>(body?: object | FormData, query?: string) => Promise<T>;
  open: (id: string) => void;
  review: (id: string) => Promise<void>;
  idea?: { skuId: string; accountId?: string; hook: string };
};

export function CreativePlanner({ accounts, dossiers, assets, request, open, review, idea }: Props) {
  const firstAccount = idea?.accountId ?? accounts.find(account => account.category === dossiers.find(dossier => dossier.id === idea?.skuId)?.category)?.id ?? accounts[0]?.id ?? "";
  const [accountId, setAccountId] = useState(firstAccount);
  const [skuId, setSkuId] = useState(idea?.skuId ?? "");
  const [angle, setAngle] = useState(idea?.hook ?? "");
  const [refs, setRefs] = useState<string[]>(() => assets.filter(asset => idea && asset.skuId === idea.skuId && asset.role === "product").slice(0,1).map(asset => asset.id));
  const [ids, setIds] = useState<string[]>();
  const referencePlayer = useRef<HTMLVideoElement>(null);
  const [cuts, setCuts] = useState<number[]>([]);
  const [results, setResults] = useState<Production[]>([]);
  const [history, setHistory] = useState<Production[]>([]);
  const [research, setResearch] = useState<ReturnType<typeof operationsData>["research"]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const account = accounts.find(item => item.id === accountId);
  const dossier = dossiers.find(item => item.id === skuId && item.category === account?.category);
  const available = assets.filter(asset => dossier && (!asset.skuId || asset.skuId === skuId) && asset.role !== "voiceover");
  const chosen = available.filter(asset => refs.includes(asset.id));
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
      <h2>商品研究与创意策划</h2>
      <div className={styles.form}>
        <label className={styles.field}>策划账号<select aria-label="策划账号" value={accountId} disabled={busy} onChange={event => {
          setAccountId(event.target.value); setSkuId(""); setRefs([]); setCuts([]); reset();
        }}>{accounts.map(item => <option key={item.id} value={item.id}>{item.name} · {categories[item.category].label}</option>)}</select></label>
        <label className={styles.field}>策划商品<select aria-label="策划商品" value={dossier?.id ?? ""} disabled={busy} onChange={event => {
          setSkuId(event.target.value); setRefs([]); setCuts([]); reset();
        }}><option value="">选择 SKU</option>{dossiers.filter(item => item.category === account?.category).map(item =>
          <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</select></label>
      </div>
      {dossier && brief && <div className={styles.grid}>
        <div className={styles.stack}>
          <h3>商品证据</h3><p>{dossier.facts}</p>
          <p>依据 · {brief.proof}</p>
          {dossier.claims && <p>{dossier.evidence ? `可用卖点 · ${dossier.claims}` : "该 SKU 的卖点还缺依据，策划仅使用商品事实与可见演示。"}</p>}
          <h3>品类镜头板</h3><ol>{brief.shots.map(item => <li key={item}>{item}</li>)}</ol>
          <h3>评论线索</h3>
          {comments?.topics.length ? comments.topics.map(topic => <details key={topic.name}>
            <summary>{topic.name} · {topic.count} 条</summary>
            <ul>{topic.examples.map(line => <li key={line}>{line}</li>)}</ul>
            <button disabled={busy} onClick={() => { setAngle(topic.hook); reset(); }}>用这个购买疑问</button>
          </details>) : <p>可在「运营与评论」录入评论。本次策划也可直接使用商品事实。</p>}
        </div>
        <div className={styles.stack}>
          {groupIds.length > 0 && <label className={styles.field}>已保存的策划批次<select aria-label="已保存的策划批次"
            value={results[0]?.creative?.groupId ?? ""} disabled={busy} onChange={event => {
              setResults(history.filter(item => item.creative?.groupId === event.target.value)); setIds(undefined);
            }}><option value="">选择批次</option>{groupIds.map(id => <option key={id} value={id}>{history.find(item => item.id === id)?.title} · {id.slice(0,8)}</option>)}
          </select></label>}
          <h3>入选素材</h3>
          <div className={styles.references}>{available.map(asset => <label key={asset.id}>
            <input type="checkbox" checked={refs.includes(asset.id)}
              disabled={busy || (!refs.includes(asset.id) && (chosen.length >= 8 || asset.role === "pacing" && Boolean(pacing)))}
              onChange={event => {
                setRefs(event.target.checked ? [...refs, asset.id] : refs.filter(id => id !== asset.id));
                if (asset.role === "pacing") setCuts([]);
                reset();
              }} />{roles[asset.role]} · {asset.name}{asset.tag && ` · ${assetTags[asset.tag]}`}
          </label>)}</div>
          {account?.profile?.presenterAssetId && available.some(asset => asset.id === account.profile?.presenterAssetId) &&
            !refs.includes(account.profile.presenterAssetId) && <button disabled={busy || refs.length >= 8} onClick={() => {
              setRefs([...refs, account.profile!.presenterAssetId!]); reset();
            }}>加入账号常用达人图</button>}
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
          <button className={styles.primary} disabled={busy || !chosen.some(asset => asset.role === "product")}
            onClick={() => void perform(async () => {
              const projectIds = ids ?? Array.from({ length: 3 }, () => crypto.randomUUID());
              setIds(projectIds);
              const saved = await request<Production[]>({ action: "creative-projects", ids: projectIds, accountId, skuId,
                refs: chosen.map(item => item.id), cuts, angle });
              setResults(saved);
              setHistory(items => [...saved, ...items.filter(item => !projectIds.includes(item.id))]);
            })}>{busy ? "正在策划…" : "建立三套结构不同的创作草稿"}</button>
        </div>
      </div>}
    </section>
    {results.length > 0 && <section className={styles.panel}>
      <h2>本轮创作草稿</h2><div className={styles.playbooks}>{results.map(result => <article className={styles.job} key={result.id}>
        <h3>{result.title}</h3><p>{formats[result.format].label} · {result.shots.length} 镜</p>
        <p>{result.script[0].action}</p>
        <button onClick={() => open(result.id)}>打开{formats[result.format].label}草稿</button>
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
