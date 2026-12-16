"use client";

import { useState, type ReactNode } from "react";
import {
  Home, Clapperboard, ImagePlus, Package, Images, ContactRound, ClipboardCheck,
  ChartNoAxesCombined, Wallet, SlidersHorizontal, DatabaseBackup, Cable, Lightbulb,
  PanelLeftClose, PanelLeftOpen, Plus, ListChecks, Film, type LucideIcon,
} from "lucide-react";
import { destinations, destinationPath, readDestination, type Destination } from "./shop-navigation";
import css from "./navigation.module.css";

const groups: { name: string; links: [Destination, LucideIcon][] }[] = [
  { name: "创作", links: [["home", Home], ["projects", Clapperboard], ["images", ImagePlus], ["planning", Lightbulb]] },
  { name: "资产", links: [["library", Package], ["assets", Images], ["presenters", ContactRound]] },
  { name: "运营", links: [["jobs", ClipboardCheck], ["operations", ChartNoAxesCombined], ["costs", Wallet]] },
  { name: "设置", links: [["accounts", SlidersHorizontal], ["api-connections", Cable], ["backup", DatabaseBackup]] },
];
const transient: Record<string, string> = {
  "start-video": "新建视频", assistant: "创作助手", create: "视频创作", quick: "批量试做",
};

export function ShopFrame({ view, navigate, create, account, mode, busy, children }: {
  view: string; navigate: (page: Destination) => void; create: () => void;
  account: ReactNode; mode: string; busy: boolean; children: ReactNode;
}) {
  const editing = view === "create";
  const [compact, setCompact] = useState(false);
  const [expandEditor, setExpandEditor] = useState(false);
  const collapsed = editing ? !expandEditor : compact;
  const selected = editing || view === "quick" ? "projects" : readDestination(view);
  const title = transient[view] ?? destinations[selected];
  const link = (page: Destination, Icon: LucideIcon) => (
    <a key={page} href={destinationPath(page)} aria-label={destinations[page]}
      title={collapsed ? destinations[page] : undefined} aria-current={selected === page && view !== "start-video" && view !== "assistant" ? "page" : undefined}
      onClick={event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        if (!busy) navigate(page);
      }}>
      <Icon size={18} strokeWidth={1.8} aria-hidden />
      {!collapsed && <>{destinations[page]}{page === "operations" && <small>Beta</small>}</>}
    </a>
  );
  return <div className={css.frame} data-collapsed={collapsed}>
    <aside className={css.side}>
      <a className={css.logo} href="/shop" aria-label="返回工作台" onClick={e => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        e.preventDefault();
        if (!busy) navigate("home");
      }}>
        <span><Film size={20} /></span>
        {!collapsed && <strong>TikTok Shop <small>工作台</small></strong>}
      </a>
      <button className={css.newVideo} disabled={busy} onClick={create} aria-label="新建视频" aria-current={view === "start-video" || view === "assistant" ? "page" : undefined} title="新建视频">
        <Plus size={18} />{!collapsed && "新建视频"}
      </button>
      <nav className={css.nav} aria-label="工作台">
        {groups.map(group => <div key={group.name} className={css.group}>
          {!collapsed && <div className={css.caption}>{group.name}</div>}
          {group.links.map(([page, Icon]) => link(page, Icon))}
        </div>)}
      </nav>
      <button className={css.collapse} onClick={() => editing ? setExpandEditor(!expandEditor) : setCompact(!compact)}
        aria-label={collapsed ? "展开导航" : "收起导航"} title={collapsed ? "展开导航" : "收起导航"}>
        {collapsed ? <PanelLeftOpen size={17} /> : <><PanelLeftClose size={17} />收起导航</>}
      </button>
    </aside>
    <div className={css.page}>
      <header className={css.head}>
        <h1>{title}</h1>
        <span className={css.mode}>{mode}</span>
        <div className={css.tools}>{account}{link("tasks", ListChecks)}</div>
      </header>
      {children}
    </div>
  </div>;
}
