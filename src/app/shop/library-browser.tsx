"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { assetLabel, categories, roles, type Asset, type Category, type Dossier } from "@/lib/commerce/compiler";
import { assetTags } from "@/lib/commerce/planning";
import styles from "./workbench.module.css";

type LibraryProps = {
  assets: Asset[]; dossiers: Dossier[]; selected: string; category?: Category; choose: (id: string) => void;
};
const url = (asset: Asset) => "/api/shop?asset=" + encodeURIComponent(asset.id);

export function Catalog({ assets, dossiers, selected, category, choose }: LibraryProps) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const found = dossiers.filter(d => (all || !category || category === d.category) &&
    (d.name + " " + d.sku).toLowerCase().includes(query.trim().toLowerCase()));
  return <aside className={styles.panel}>
    <div className={styles.jobHeader}><h2>商品库 · {found.length}</h2>
      <button type="button" onClick={() => choose("")}>新建商品</button></div>
    <label className={styles.field}><input type="search" aria-label="搜索商品" placeholder="搜索商品名或 SKU" value={query} onChange={e => setQuery(e.target.value)} /></label>
    {category && <label><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> 查看其他品类的共享商品</label>}
    <div className={styles.reviewRail}>
      {found.map(d => {
        const refs = assets.filter(a => a.skuId === d.id);
        const cover = refs.find(a => a.role === "product" && !a.imageKind) ?? refs.find(a => a.role === "product");
        return <button type="button" key={d.id} aria-pressed={selected === d.id} onClick={() => choose(d.id)}>
          <div className={styles.skuCard}>
            {cover ? <Image unoptimized src={url(cover)} alt="" width={56} height={56} /> : <small>缺原图</small>}
            <div><strong>{d.name}</strong><p>{d.sku}</p><small>{categories[d.category].label} · {refs.length} 份素材</small></div>
          </div>
        </button>;
      })}
      {!found.length && <p>{query.trim() ? "没有匹配的商品，请调整搜索词。" :
        category && !all ? "还没有" + categories[category].label + "商品，请在右侧填写资料。" : "先填写右侧商品资料。"}</p>}
    </div>
  </aside>;
}

export function AssetBrowser({ assets, dossiers, selected, tag, busy, request, focus, onUseImage, openProduct, openRole }: Omit<LibraryProps, "choose" | "category"> & {
  openProduct?: (id: string) => void; openRole?: (id: string) => void;
  focus?: { id: string; label: string }; onUseImage?: (skuId: string, assetId: string) => void;
  busy: boolean; tag: (id: string, value: string) => void; request: <T>(body?: object, query?: string) => Promise<T>;
}) {
  const [role, setRole] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(selected);
  const [limit, setLimit] = useState(24);
  const [usage, setUsage] = useState<Record<string, number>>();
  useEffect(() => {
    let active = true;
    request<Record<string, number>>(undefined, "?assetUse=1").then(result => { if (active) setUsage(result); }, () => {});
    return () => { active = false; };
  }, [request, assets]);
  const found = assets.filter(asset => {
    const d = dossiers.find(d => d.id === asset.skuId);
    return (!role || (role === "approved" ? asset.imageKind : role === "original" ? asset.role === "product" && !asset.imageKind : asset.role === role)) && (!filter || (filter === "*" ? !asset.skuId : filter === asset.skuId)) &&
      [asset.name, d?.sku, d?.name, asset.tag && assetTags[asset.tag]].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  });
  if (focus) found.sort((a, b) => Number(b.id === focus.id) - Number(a.id === focus.id));
  return <section className={styles.panel}>
    <h2>素材库 · {found.length}</h2>
    <p>商品库上传的原图、审核入库的商品图和角色库的人物图都能在这里找到，无需重复上传。</p>
    <div className={styles.form}>
      <label className={styles.field}>搜索素材<input type="search" placeholder="名称、标签或 SKU" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <label className={styles.field}>商品范围<select value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">全部商品与共享</option><option value="*">仅共享素材</option>
        {dossiers.map(d => <option key={d.id} value={d.id}>{d.name} · {d.sku}</option>)}
      </select></label>
      <label className={styles.field}>按用途筛选<select aria-label="按用途筛选" value={role} onChange={e => setRole(e.target.value)}>
        <option value="">全部用途</option><option value="original">商品原图</option><option value="approved">商品图制作已入库</option>
        {Object.entries(roles).filter(([id]) => id !== "product").map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>
    {filter !== selected && <p className={styles.callout}>筛选只影响右侧列表，上传仍按左侧「所属商品」保存。</p>}
    <div className={styles.mediaShelf}>
      {found.slice(0, limit).map(a => <article key={a.id} className={styles.job}>
        {focus?.id === a.id && <span className={styles.badge}>{focus.label}</span>}
        {a.mime.startsWith("image/") ? <div className={styles.mediaThumbnail}><Image src={url(a)} unoptimized fill alt={a.name} /></div> :
          a.mime.startsWith("audio/") ? <audio controls preload="none" src={url(a)} /> :
            <video controls preload="metadata" src={url(a)} />}
        <a href={url(a)} target="_blank" rel="noreferrer">{a.name}</a>
        <p>{assetLabel(a)} · {a.skuId && openProduct
          ? <button className={styles.textLink} type="button" disabled={busy} aria-label={"查看商品档案 " + dossiers.find(d => d.id === a.skuId)?.sku}
            onClick={() => a.skuId && openProduct(a.skuId)}>{dossiers.find(d => d.id === a.skuId)?.sku} ↗</button>
          : dossiers.find(d => d.id === a.skuId)?.sku ?? "共享"}</p>
        {onUseImage && a.skuId && a.role === "product" && <button type="button" className={focus?.id === a.id ? styles.primary : undefined} disabled={busy}
          onClick={() => a.skuId && onUseImage(a.skuId, a.id)}>用这张图做视频</button>}
        {a.role === "presenter" && !a.skuId && openRole && <button className={styles.textLink} disabled={busy} type="button"
          onClick={() => openRole(a.id)}>查看角色与绑定账号</button>}
        {usage && <p><small>{usage[a.id] ?? 0} 个草稿引用</small></p>}
        <label className={styles.field}>用途标签<select aria-label={a.name + " 用途标签"} value={a.tag ?? ""} disabled={busy}
          onChange={e => tag(a.id, e.target.value)}>
          <option value="">无标签</option>{Object.entries(assetTags).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </article>)}
    </div>
    {!found.length && <p>当前范围没有素材，可以上传或调整筛选。</p>}
    {found.length > limit && <button onClick={() => setLimit(n => n + 24)}>加载更多素材</button>}
  </section>;
}
