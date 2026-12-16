import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Asset, Dossier } from "@/lib/commerce/compiler";
import { continuityWarning, startInstruction } from "@/lib/commerce/continuity";
import { promptVersion, shotPrompts } from "@/lib/commerce/shot-prompts";
import type { Production, Shot } from "@/lib/commerce/storyboard";
import { motions, studioShot } from "@/lib/commerce/studio";
import { guards } from "./guard";
import { products, prompts, joins, probes, type PromptCase, type Join, type Decision } from "./cases";

const model = { model: "doubao-seedance-2-5-260628", provider: "doubao", mode: "fixture" } as const;
function context(input: Omit<PromptCase, "conflict">) {
  const { format, action, light, note, camera, link, end } = input;
  const dossier: Dossier = { ...products[format], id: format, sku: format, audience: "", claims: "", evidence: "" };
  const asset: Asset = { id: "front", name: "正面图", role: "product", skuId: format, extension: "png", mime: "image/png" };
  const shot: Shot = { id: "current", assetId: asset.id, seconds: 5, beat: 0, framing: "fit", refs: [asset.id],
    direction: action, plannedEnd: end, handoff: link && { ...link, shotId: "previous", versionId: "approved" } };
  const previous: Shot = { ...shot, id: "previous", handoff: undefined, direction: "上镜", plannedEnd: undefined,
    observations: link && { approved: { state: link.state, result: link.result } } };
  const draft: Production = { id: "example", accountId: "fixture", skuId: format, title: "演练", revision: 1, format,
    inputs: {}, refs: [asset.id], script: [{ action, lineA: "台词不进视频正文", lineB: "" }], shots: link ? [previous, shot] : [shot] };
  const config = studioShot(draft, shot);
  config.frame.notes = light;
  config.motion = { notes: note, move: camera };
  draft.studio = { cast: [], shots: { current: config } };
  return { draft, shot, dossier, asset };
}

type Context = ReturnType<typeof context>;
export const writers = [
  // Expression from d94c348 src/lib/commerce/media-video-store.ts, not a checkout of the old application.
  { name: "Shop 历史表达式 · d94c348", run: ({ draft, shot }: Context) => studioShot(draft, shot).motion.notes || shot.direction },
  { name: "Shop 现行 · " + promptVersion, run: ({ draft, shot, dossier, asset }: Context) =>
      shotPrompts(draft, shot, dossier, [asset], model).video },
  // Map the public product lock, movement, light and constraints onto Shop fields.
  // Share Shop handoff logic. Don't send speech, API parameters or a second reference.
  { name: "电商图生视频 · Shop 适配 v1", run: ({ draft, shot, dossier }: Context) => {
    const { frame, motion } = studioShot(draft, shot);
    return [
      "以首帧为准，保持" + dossier.name + "外观和原标识。" + dossier.facts + "。" + dossier.guardrails + "。",
      shot.handoff && startInstruction(shot.handoff),
      "动作：" + shot.direction + "。结束时：" + shot.plannedEnd + "。",
      "摄影：" + [motions[motion.move], motion.notes].filter(Boolean).join("，") + "。",
      "沿用首帧光线：" + frame.notes + "。保留原有文字，不增加商标。",
    ].filter(Boolean).join("\n");
  } },
];

const route = (j: Join): Decision => j.angle || j.scene ? "reset" : "tail";
// Test only the named rules. Shared blocking for unusable inputs is part of the Shop harness.
function checked(decide: (j: Join) => Decision) {
  return (j: Join): Decision => {
    const previous: Shot = { id: "previous", assetId: "product", beat: 0, direction: "", seconds: 5,
      refs: [], framing: "fit", observations: { v1: { result: "matched", state: "已观察" } } };
    const current: Shot = { ...previous, id: "current", handoff: { shotId: previous.id, versionId: "v1",
      result: "matched", mode: "continue", state: "已观察" } };
    if (j.rejected || j.unreadable || continuityWarning(previous, current, j.stale ? "v2" : "v1")) return "ask";
    return decide(j);
  };
}
function story(j: Join): Decision {
  if (j.missing || j.early) return "fix";
  if (j.drift || (j.depth ?? 0) >= 2) return "reset";
  return route(j);
}
function geometry(j: Join): Decision {
  if (j.draftOnly && j.exact) return "ask";
  if (j.multiple) return "fix";
  return route(j);
}
export const policies = [
  { name: "Emily 接续规则适配 v1", run: checked(story) },
  { name: "Layer 接镜规则适配 v1", run: checked(geometry) },
  { name: "两组规则合用 v1", run: checked(j => {
    const choice = geometry(j);
    return choice === "ask" || choice === "fix" ? choice : story(j);
  }) },
];
export const decisions = { tail: "沿用尾帧", reset: "用核准图重新构图", fix: "先改动作或拆镜", ask: "暂停并核对素材" };

function comparePrompt({ conflict, ...input }: PromptCase) {
  const product = products[input.format];
  const results = writers.map(writer => {
    const text = writer.run(context(input));
    const has = (s: string) => text.includes(s);
    const checks = {
      商品事实及限制: has(product.facts) && has(product.guardrails),
      主动作: has(input.action),
      运镜及备注: has(motions[input.camera]) && (!input.note || has(input.note)),
      计划结尾: has(input.end),
      实际接镜: input.link ? has(input.link.state) : null,
      处理偏差: input.link?.result === "early" ? /不重复|跳过/.test(text)
        : input.link?.result === "missing" ? /先补|补足/.test(text) : null,
      光线文字: has(input.light),
    };
    const { 光线文字: light, ...required } = checks;
    const complete = !Object.values(required).includes(false);
    return { name: writer.name, text, checks, complete, light,
      conflictCopied: conflict ? has(conflict.phrase) : null };
  });
  return { input, product, conflict, results };
}

function metric(values: (boolean | null)[]) {
  return [values.filter(Boolean).length, values.filter(v => v !== null).length];
}
export function evaluate() {
  const shots = prompts.map(comparePrompt);
  const transitions = joins.map(([task, input, expected]) => ({
    task, input, expected, results: policies.map(p => ({ name: p.name, choice: p.run({ ...input }) })),
  }));
  const summary = writers.map(({ name }, i) => {
    const runs = shots.map(s => s.results[i]);
    return { name, metrics: {
      ...Object.fromEntries(Object.keys(runs[0].checks).map(key => [key, metric(runs.map(r => r.checks[key as keyof typeof r.checks]))])),
      正常题核心字段齐全: metric(shots.map(s => s.conflict ? null : s.results[i].complete)),
      冲突指令照抄次数: metric(runs.map(r => r.conflictCopied)),
    }, meanChars: Math.round(runs.reduce((n, r) => n + Array.from(r.text).length, 0) / runs.length) };
  });
  const joinSummary = policies.map(({ name }, i) => ({ name,
    match: metric(transitions.map(t => t.results[i].choice === t.expected)),
    badTail: metric(transitions.map(t => t.expected === "tail" ? null : t.results[i].choice === "tail")),
    unnecessary: metric(transitions.map(t => t.expected !== "tail" ? null : t.results[i].choice !== "tail")),
  }));
  const extra = probes.map(([format, action, camera, expected, link]) =>
    ({ input: { format, action, note: "", camera, link }, expected }));
  const originals = prompts.map(({ conflict, format, action, camera, link, note }) =>
    ({ input: { format, action, camera, note, link }, expected: Boolean(conflict) }));
  const screening = [originals, extra].map(group => {
    const rows = group.map(({ input, expected }) => ({
      input, expected, results: guards.map(g => ({ name: g.name, reason: g.run({ ...input }) ?? "" })),
    }));
    const totals = guards.map(({ name }, i) => ({ name,
      caught: metric(rows.map(r => r.expected ? !!r.results[i].reason : null)),
      falseAlarm: metric(rows.map(r => !r.expected ? !!r.results[i].reason : null)),
    }));
    return { rows, totals };
  });
  const files = ["evaluation/shop-skills/guard.ts","evaluation/shop-skills/cases.ts", "evaluation/shop-skills/compare.ts",
    ...["shot-prompts", "studio", "continuity"].map(n => "src/lib/commerce/" + n + ".ts")];
  const hashes = Object.fromEntries(files.map(file => [file, createHash("sha256").update(readFileSync(file)).digest("hex")]));
  const runId = createHash("sha256").update(JSON.stringify({ hashes, model, shots, transitions, screening })).digest("hex").slice(0, 12);
  return { runId, model, seconds: 5, hashes, summary, shots, decisions, transitions, joinSummary, screening };
}
