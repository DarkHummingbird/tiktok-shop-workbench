"use client";

import { useState } from "react";
import type { Account, Dossier } from "@/lib/commerce/compiler";
import styles from "./workbench.module.css";

export function useListFilters() {
  const [query, querySet] = useState("");
  const [account, accountSet] = useState("");
  const [sku, skuSet] = useState("");
  const [status, statusSet] = useState("");
  const [archive, archiveSet] = useState("active");
  return {
    query, account, sku, status, archive,
    querySet, accountSet, skuSet, statusSet, archiveSet,
    matches(item: { title: string; accountId: string; skuId: string; status: string; archived?: boolean }) {
      return (!account || item.accountId === account) && (!sku || item.skuId === sku)
        && (!status || item.status === status) && (archive === "all" || Boolean(item.archived) === (archive === "archived"))
        && item.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
    },
  };
}

export function ListFilters({ filters, accounts, dossiers, statuses }: {
  filters: ReturnType<typeof useListFilters>;
  accounts: Account[];
  dossiers: Dossier[];
  statuses: Record<string, string>;
}) {
  return <div className={styles.form}>
    <label className={styles.field}>搜索标题<input type="search" value={filters.query} onChange={event => filters.querySet(event.target.value)} /></label>
    <label className={styles.field}>筛选账号<select value={filters.account} onChange={event => filters.accountSet(event.target.value)}>
      <option value="">全部账号</option>{accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label className={styles.field}>筛选商品<select value={filters.sku} onChange={event => filters.skuSet(event.target.value)}>
      <option value="">全部商品</option>{dossiers.map(item => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}
    </select></label>
    <label className={styles.field}>筛选状态<select value={filters.status} onChange={event => filters.statusSet(event.target.value)}>
      <option value="">全部状态</option>{Object.entries(statuses).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    <label className={styles.field}>归档范围<select value={filters.archive} onChange={event => filters.archiveSet(event.target.value)}>
      <option value="active">未归档</option><option value="archived">已归档</option><option value="all">全部</option>
    </select></label>
  </div>;
}
