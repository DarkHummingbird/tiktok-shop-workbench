import { store, workspace } from "./store";
import { creativeDrafts } from "./planning";
import { saveProduction } from "./production-store";

export function buildCreativeProjects(accountId: string, skuId: string, ids: string[], refs: string[], angle: string, cuts: number[]) {
  return store().transaction(() => {
    const data = workspace();
    const account = data.accounts.find(item => item.id === accountId);
    const dossier = data.dossiers.find(item => item.id === skuId);
    if (!account || !dossier || account.category !== dossier.category) throw new Error("请选择同品类的账号与 SKU");
    const drafts = ids.map(id => store().prepare("SELECT draft,revision FROM productions WHERE id=?").get(id) as { draft: string; revision: number } | undefined);
    if (drafts.every(Boolean)) {
      const existing = drafts.map(row => ({ ...JSON.parse(row!.draft), revision: row!.revision }));
      if (existing.every(draft => draft.creative && draft.accountId === accountId && draft.skuId === skuId)) return existing;
      throw new Error("策划编号已被其他项目使用");
    }
    if (drafts.some(Boolean)) throw new Error("部分策划编号已被使用");
    const assets = refs.map(id => data.assets.find(asset => asset.id === id && (!asset.skuId || asset.skuId === skuId)));
    if (assets.some(item => !item) || !assets.some(asset => asset?.role === "product" && asset.skuId === skuId)
        || assets.filter(asset => asset?.role === "pacing").length > 1) throw new Error("请选择商品原图，且最多选择一条参考视频");
    const row = store().prepare("SELECT comments FROM product_research WHERE skuId=?").get(skuId) as { comments: string } | undefined;
    return creativeDrafts({ account, dossier, assets: assets.filter(asset => asset !== undefined), comments: row?.comments ?? "", cuts, angle })
      .map((draft, index) => saveProduction({ ...draft, id: ids[index], creative: { ...draft.creative!, groupId: ids[0] } }, 0));
  }).immediate();
}
