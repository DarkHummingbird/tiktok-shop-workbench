import type { VideoImageSeed } from "@/lib/commerce/product-images";
import type { Account, Asset, Dossier } from "@/lib/commerce/compiler";

// Only restorable destinations get a URL. Project stages, review focus and
// transient handoffs between tools are owned by the editor and workbench.
export const destinations = {
  home: "工作台", projects: "视频项目", images: "商品图制作", planning: "视频策划",
  library: "商品库", assets: "素材库", presenters: "角色库", jobs: "审核与交付",
  operations: "运营分析", accounts: "账号设置", costs: "费用与预算",
  "api-connections": "API 与模型", backup: "备份与恢复", tasks: "任务中心",
} as const;

export type Destination = keyof typeof destinations;
export function readDestination(key: string | null): Destination {
  return key && Object.hasOwn(destinations, key) ? key as Destination : "home";
}

export function destinationPath(view: string, jobId = "") {
  if (view === "start-video" || view === "assistant") return "/shop?view=" + view;
  const key = readDestination(view);
  if (key === "home") return "/shop";
  const query = new URLSearchParams({ view: key });
  if ((key === "jobs" || key === "operations") && jobId) query.set("job", jobId);
  return "/shop?" + query.toString();
}

// Keep only local identifiers in history. Resolve the selection again after a
// reload or Back, so a removed asset can never silently become another SKU.
export function videoEntryPath(view: "start-video" | "assistant", workspaceKey: string, seed?: VideoImageSeed, session?: string) {
  if (!seed && !session) return destinationPath(view);
  const query = new URLSearchParams({ view, workspace: workspaceKey });
  if (seed) {
    query.set("sku", seed.skuId);
    for (const id of seed.refs) query.append("image", id);
  }
  if (view === "assistant" && session) query.set("conversation", session);
  return "/shop?" + query;
}

export function readVideoEntry(query: URLSearchParams, data: {
  workspaceKey: string; dossiers: Pick<Dossier, "id">[]; assets: Pick<Asset, "id" | "skuId" | "role">[];
}): { seed?: VideoImageSeed; session?: string; invalid?: boolean } {
  if (!query.has("workspace")) return {};
  if (query.get("workspace") !== data.workspaceKey) return { invalid: true };
  const session = query.get("view") === "assistant" ? query.get("conversation") || undefined : undefined;
  const skuId = query.get("sku");
  if (!skuId) return { session };
  const refs = query.getAll("image");
  if (!data.dossiers.some(item => item.id === skuId) || refs.length > 2 || new Set(refs).size !== refs.length ||
    refs.some(id => !data.assets.some(asset => asset.id === id && asset.skuId === skuId &&
      (asset.role === "product" || asset.role === "scene")))) return { invalid: true };
  return { seed: { skuId, refs }, session };
}

// A shared product can start a project only with an account in the same category.
export function firstVideoStep(accounts: Pick<Account, "id" | "category">[], dossiers: Pick<Dossier, "category">[], scope: string) {
  const owners = scope ? accounts.filter(account => account.id === scope) : accounts;
  if (!owners.length) return "account";
  const categories = new Set(owners.map(account => account.category));
  return dossiers.some(product => categories.has(product.category)) ? "video" : "product";
}
