import { randomUUID } from "node:crypto";
import { QuoteRequired, type TextClient } from "./agent-text";
import { rewriteStory, validateChanges } from "./story-rewrite";
import { recordSkill } from "./skill-history";
import { draftSnapshot, pendingScriptReview, readProduction, saveProduction } from "./production-store";
import { applyTextEdits, planStoryRepair, type TextEdit } from "./story-audit";
import { store } from "./store";

type Revision = { revision: number; edits: TextEdit[]; undone: boolean };

export function latestStoryRepair(id: string): Revision | null {
  const row = store().prepare("SELECT revision, edits, undone FROM story_repairs WHERE project=? ORDER BY revision DESC LIMIT 1")
    .get(id) as { revision: number; edits: string; undone: number } | undefined;
  return row ? { revision: row.revision, edits: JSON.parse(row.edits), undone: Boolean(row.undone) } : null;
}

// Short-lived, server-owned proposals. Restarting the app discards unconfirmed text.
const previews = new Map<string,{ expires:number; snapshot:string; edits:TextEdit[] }>();
const running = new Set<string>();
export async function previewStoryRepair(id:string, revision:number, client:TextClient) {
  const draft=readProduction(id);
  if (draft.revision!==revision || pendingScriptReview(id,revision)) throw new Error("请先保存并处理脚本评审，再重新核对版本");
  if (running.has(id)) throw new Error("本项目正在返工，请等待完成");
  const product=draftSnapshot(draft).dossier;
  const snapshot=JSON.stringify([draft,product]);
  const skill={id:"story.rewrite",version:1};
  running.add(id);
  try {
    const {attempts,edits,remaining}=await rewriteStory(draft,product,client.ask,1);
    const latest=readProduction(id);
    if (snapshot!==JSON.stringify([latest,draftSnapshot(latest).dossier])) throw new Error("草稿或商品已更新，请重新核对");
    if (!edits.length) throw new Error(attempts.length ? "返工未通过复查，请手动修改。"+attempts.at(-1)?.problem : "没有可交给模型修改的画面");
    for (const [key,value] of previews) if (value.expires<Date.now()) previews.delete(key);
    if (previews.size>=64) previews.delete(previews.keys().next().value!);
    const ticket=randomUUID();
    previews.set(ticket,{snapshot,edits,expires:Date.now()+15*60*1000});
    recordSkill(id,skill,"成功",`${client.model} 返工 ${attempts.length} 轮，${edits.length} 处通过文字复查，待确认`);
    return {ticket,edits,remaining,rounds:attempts.length};
  } catch (e) {
    if (e instanceof QuoteRequired) throw e;
    recordSkill(id,skill,"失败",e instanceof Error ? e.message : "未生成改稿");
    throw e;
  } finally { running.delete(id); }
}

export function confirmStoryRepair(id: string, revision: number, undo: boolean, expected: unknown) {
  const db = store();
  return db.transaction(() => {
    const draft = readProduction(id);
    if (draft.revision !== revision) throw new Error("草稿有更新，请重新打开并核对返工内容");
    if (pendingScriptReview(id,revision)) throw new Error("本版脚本评审待确认，请先处理评审意见");
    const product = draftSnapshot(draft).dossier;
    const plan = planStoryRepair(draft,product);
    const previous = latestStoryRepair(id);
    if (undo && (!previous || previous.undone || previous.revision !== revision))
      throw new Error("只能撤回当前版本刚采用的返工");
    const ticket = !undo && expected && typeof expected==="object" && "ticket" in expected ? expected.ticket : undefined;
    const proposal = typeof ticket==="string" ? previews.get(ticket) : undefined;
    if (ticket!==undefined && (!proposal || proposal.expires<Date.now() || proposal.snapshot!==JSON.stringify([draft,product])))
      throw new Error("改稿预览已过期或草稿已更新，请重新生成");
    const edits = undo ? previous!.edits : proposal?.edits ?? plan.edits;
    // The client only confirms a preview. No submitted text is trusted as a patch.
    const preview = { skuId: draft.skuId, facts: product.facts, guardrails: product.guardrails, edits, ...(proposal && {ticket}) };
    if (!edits.length || JSON.stringify(expected) !== JSON.stringify(preview))
      throw new Error("商品资料或返工建议已变化，请刷新后重新核对");
    if (proposal) validateChanges(draft,product,edits);
    const change = applyTextEdits(draft,edits,undo);
    const saved = saveProduction(change,revision);
    if (undo) {
      db.prepare("UPDATE story_repairs SET undone=1 WHERE project=? AND revision=?").run(id,revision);
    } else {
      db.prepare("INSERT INTO story_repairs (project,revision,edits) VALUES (?,?,?)")
        .run(id,saved.revision,JSON.stringify(edits));
    }
    recordSkill(id,{id:"story.repair",version:2},"已确认",
      `第 ${revision} 版 → 第 ${saved.revision} 版，${undo ? "已撤回" : "已采用"} ${edits.length} 处画面改稿。复查还有 ${planStoryRepair(saved,product).issues.length} 处提醒。未重做媒体。`);
    return saved;
  }).immediate();
}
