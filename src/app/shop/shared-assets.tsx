"use client";

import Image from "next/image";
import { useState } from "react";
import { useProductLibraryStore } from "@/lib/stores/product-library-store";
import { useCharacterStore } from "@/lib/stores/project-store";
import type { Account, Asset } from "@/lib/commerce/compiler";
import styles from "./workbench.module.css";

export function LegacyLinks() {
  return <details className={styles.panel}>
    <summary>查找旧版 ClipForge 资料</summary>
    <p>旧项目、素材和任务单独保存，不在 Shop 备份中。下列链接在新标签页打开。旧版工具的操作不计入 Shop 预算。</p>
    <div className={styles.actions}>
      <a className={styles.button} href="/projects" target="_blank" rel="noreferrer">旧项目与成片</a>
      <a className={styles.button} href="/products" target="_blank" rel="noreferrer">旧商品库</a>
      <a className={styles.button} href="/presenters" target="_blank" rel="noreferrer">旧主播库</a>
      <a className={styles.button} href="/legacy" target="_blank" rel="noreferrer">旧版资料与偏好</a>
    </div>
  </details>;
}

// Reading previous browser records is opt-in. Only the normal Shop save action
// can create a dossier. Never treat a legacy description as verified evidence.
export function LegacyProductFields() {
  const products = useProductLibraryStore(s => s.products);
  const [id, setId] = useState(() => typeof window === "undefined" ? "" :
    new URLSearchParams(window.location.search).get("legacyProduct") ?? "");
  const [message, setMessage] = useState("");
  const item = products.find(p => p.id === id);
  if (!products.length) return null;
  return <details open={item ? true : undefined} className={styles.callout}>
    <summary>从旧商品库带入资料</summary>
    <label className={styles.field}>旧商品<select value={id} onChange={e => { setId(e.target.value); setMessage(""); }}>
      <option value="">选择本机旧商品</option>
      {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>
    {item && <>
      <p>待核对的旧描述 · {item.description || "无描述"}</p>
      <p>只填入空白的名称和受众。请核实品类、SKU 和商品事实，可同时上传商品原图。</p>
      <button type="button" onClick={event => {
        const form = event.currentTarget.form;
        let filled = 0;
        for (const [key, value] of Object.entries({ name: item.name, audience: item.targetAudience })) {
          const input = form?.elements.namedItem(key);
          if (input instanceof HTMLInputElement && !input.value.trim() && value) {
            input.value = value.slice(0, input.maxLength);
            filled++;
          }
        }
        setMessage(filled ? "已带入，请核对后保存。" : "没有可填的空白项，现有内容已保留。");
      }}>填入空白项</button>
      {message && <p role="status">{message}</p>}
    </>}
  </details>;
}

export type PresenterChoice = { name: string; description: string; assetId?: string };
export function PresenterShelf({ accounts, assets, busy, scope, assign, save, update, focusId }: {
  accounts: Account[]; assets: Asset[]; busy: boolean; scope: string;
  assign: (id: string, choice: PresenterChoice) => void;
  focusId?: string; update: (id: string, persona: string) => void;
  save: (form: HTMLFormElement, message: string, complete: () => void) => void;
}) {
  const characters = useCharacterStore(state => state.characters);
  const [query, setQuery] = useState("");
  const shared = assets.filter(a => a.role === "presenter" && !a.skuId);
  const found = shared.filter(a => [a.name, a.persona, ...accounts.filter(ac => ac.profile?.presenterAssetId === a.id).map(ac => ac.name)]
    .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  if (focusId) found.sort((a, b) => Number(b.id === focusId) - Number(a.id === focusId));
  const target = accounts.find(a => a.id === scope);
  return <div className={styles.stack}>
    <section className={styles.panel}>
      <h2>添加共享角色</h2>
      <p>保存人物参考图和常用人设，供多个账号复用。只用于一件商品的人物图，请在素材库上传并指定商品。</p>
      <form className={styles.actions} onSubmit={event => {
        event.preventDefault();
        save(event.currentTarget, "已保存人物参考图，可在角色库和素材库中使用", () => setQuery(""));
      }}>
        <input type="hidden" name="role" value="presenter" />
        <label className={styles.field}>角色名称<input name="name" required maxLength={180} placeholder="例如，厨房演示员" /></label>
        <label className={styles.field}>人物参考图 · PNG 或 JPEG<input name="file" type="file" accept="image/png,image/jpeg" required /></label>
        <label className={styles.field}>角色人设（可选）<textarea name="persona" rows={2} maxLength={250} placeholder="例如，穿米色围裙的咖啡师，语气轻松" /></label>
        <button type="submit" disabled={busy} className={styles.primary}>上传人物参考图</button>
      </form>
    </section>
    <section className={styles.panel}>
      <div className={styles.jobHeader}><h2>可用角色 · {found.length}</h2>
        <label className={styles.field}><input type="search" aria-label="搜索角色" placeholder="角色、人设或账号名" value={query} onChange={e => setQuery(e.target.value)} /></label>
      </div>
      <p>{target ? "当前账号 " + target.name + "。选用后，请在账号档案确认保存。" : accounts.length ? "在右上角选择账号，即可指定常用角色。已有项目不会被更改。" : "可以先上传人物图。创建账号后，即可为账号指定常用角色。"}</p>
      <div className={styles.mediaShelf}>{found.map(a => {
        const linked = accounts.filter(ac => ac.profile?.presenterAssetId === a.id);
        return <article key={a.id} className={styles.job}>
          {a.id === focusId && <span className={styles.badge}>来自素材库</span>}
          <Image src={"/api/shop?asset=" + a.id} className={styles.rolePreview} width={220} height={140} unoptimized alt={a.name}/>
          <strong>{a.name}</strong>
          {a.persona && <p>{a.persona}</p>}
          <details>
            <summary>{a.persona ? "编辑人设" : "补充人设"}</summary>
            <form key={a.persona ?? ""} className={styles.stack} onSubmit={event => {
              event.preventDefault();
              update(a.id, String(new FormData(event.currentTarget).get("persona") ?? ""));
            }}>
              <label className={styles.field}>角色人设<textarea name="persona" defaultValue={a.persona ?? ""} maxLength={250} /></label>
              <small>仅供下次绑定参考，不改已有账号和项目。</small>
              <button type="submit" disabled={busy}>保存人设</button>
            </form>
          </details>
          <p>{linked.length ? "已绑定 " + linked.map(ac => ac.name).join("、") : "尚未绑定账号"}</p>
          <button type="button" disabled={busy || !target} onClick={() => target && assign(target.id, {
            name: a.name, assetId: a.id, description: target.profile?.presenterAssetId === a.id ? target.profile.presenter || a.name : a.persona || a.name,
          })}>{target && linked.includes(target) ? "查看账号人设" : "设为常用角色"}</button>
        </article>;
      })}</div>
      {!found.length && <p className={styles.callout}>{shared.length ? "没有匹配的角色。" : "还没有共享人物图。先上传参考图，再到新项目中选用。"}</p>}
    </section>
    {!!characters.length && <details className={styles.panel}>
      <summary>从旧主播库带入人设 · {characters.length}</summary>
      <p>仅带入文字供核对，不复制旧图片链接。请在账号档案重新选定参考图，再保存。</p>
      {characters.map(c => <article key={c.id} className={styles.todo}>
        <strong>{c.name}</strong><p>{c.appearance || c.description}</p>
        <button type="button" disabled={!target || busy} onClick={() => target && assign(target.id, {
          name: c.name, description: [c.name, c.appearance || c.description].filter(Boolean).join(" · ").slice(0, 250),
        })}>带入账号档案</button>
      </article>)}
    </details>}
  </div>;
}
