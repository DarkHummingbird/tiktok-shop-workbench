"use client";

import { useState } from "react";
import type { Account, Dossier } from "@/lib/commerce/compiler";
import styles from "./workbench.module.css";

export function useListFilters(scope?: { account: string; change: (id: string) => void }) {
  const [query, querySet] = useState("");
  const [local, setLocal] = useState("");
  const account = scope?.account ?? local;
  const accountSet = scope?.change ?? setLocal;
  const [sku, skuSet] = useState("");
  const [status, statusSet] = useState("");
  const [archive, archiveSet] = useState("active");
  const [sort, sortSet] = useState("recent");
  const localActive = Boolean(query.trim() || sku || status || archive !== "active");
  return {
    localActive,
    shared: Boolean(scope),
    active: localActive || Boolean(account),
    reset() { querySet(""); if (!scope) accountSet(""); skuSet(""); statusSet(""); archiveSet("active"); },
    sort, sortSet, query, account, sku, status, archive,
    querySet, accountSet, skuSet, statusSet, archiveSet,
    matches(item: { title: string; accountId: string; skuId: string; status: string; archived?: boolean }) {
      return (!account || item.accountId === account) && (!sku || item.skuId === sku)
        && (!status || item.status === status) && (archive === "all" || Boolean(item.archived) === (archive === "archived"))
        && item.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
    },
  };
}

export function ListFilters({ filters, accounts, dossiers, statuses, compact }: {
  compact?: boolean;
  filters: ReturnType<typeof useListFilters>;
  accounts: Account[];
  dossiers: Dossier[];
  statuses: Record<string, string>;
}) {
  const primary = <>
    <label className={styles.field}>搜索标题<input type="search" value={filters.query} onChange={event => filters.querySet(event.target.value)} /></label>
    {!filters.shared && <label className={styles.field}>筛选账号<select value={filters.account} onChange={event => filters.accountSet(event.target.value)}>
      <option value="">全部账号</option>{accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>}
  </>;
  const rest = <>
    <label className={styles.field}>筛选商品<select value={filters.sku} onChange={event => filters.skuSet(event.target.value)}>
      <option value="">全部商品</option>{dossiers.map(item => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}
    </select></label>
    <label className={styles.field}>筛选状态<select value={filters.status} onChange={event => filters.statusSet(event.target.value)}>
      <option value="">全部状态</option>{Object.entries(statuses).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    <label className={styles.field}>归档范围<select value={filters.archive} onChange={event => filters.archiveSet(event.target.value)}>
      <option value="active">未归档</option><option value="archived">已归档</option><option value="all">全部</option>
    </select></label>
  </>;
  if (!compact) return <div className={styles.form}>{primary}{rest}</div>;
  const summary = [dossiers.find(item => item.id === filters.sku)?.sku, statuses[filters.status],
    filters.archive === "all" ? "含归档" : filters.archive === "archived" ? "已归档" : ""].filter(Boolean).join(" · ");
  return <div className={styles.filterBar}>
    {primary}
    {statuses.draft && <label className={styles.field}>项目排序<select value={filters.sort} onChange={event => filters.sortSet(event.target.value)}>
      <option value="recent">最近创建</option><option value="title">项目名称</option><option value="account">账号</option><option value="status">当前状态</option>
    </select></label>}
    {(filters.query || filters.sku || filters.status || filters.archive !== "active" || (!filters.shared && filters.account)) && <button type="button" onClick={filters.reset}>清空筛选</button>}
    <details><summary>更多筛选{summary && ` · ${summary}`}</summary><div className={styles.form}>{rest}</div></details>
  </div>;
}
