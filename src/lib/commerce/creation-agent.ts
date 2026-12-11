import { recordSkill } from "./skill-history";
import { motions, defaultStudio, studioShot } from "./studio";
import { formats, type Format } from "./compiler";
import { creationSkills as skills } from "./creation-skills";
import { parseProduction, readProduction, saveProduction } from "./production-store";
import { seedScript, shotLines } from "./storyboard";
import { store, workspace } from "./store";

type Turn = { role: "operator" | "assistant"; text: string; skill?: string };
export type CreationSession = {
  id: string; accountId: string; skuId: string; revision: number;
  format?: Format; refs?: string[]; inputs: Record<string, string>; messages: Turn[];
  projectId?: string;
};

function context(session: Pick<CreationSession, "skuId" | "accountId" | "refs">) {
  const data = workspace();
  const account = data.accounts.find(item => item.id === session.accountId);
  const dossier = data.dossiers.find(item => item.id === session.skuId);
  if (!account || !dossier || account.category !== dossier.category) throw new Error("请选择同品类的账号和商品");
  const assets = data.assets.filter(item => !item.skuId || item.skuId === dossier.id);
  const preferred = (session.refs ?? []).map(id => assets.find(item => item.id === id));
  if (preferred.some(item => !item || !["product", "scene", "presenter"].includes(item.role)
    || (item.role === "product" && item.skuId !== dossier.id))) throw new Error("预选图片必须属于当前商品或是可共享参考图");
  const product = preferred.find(item => item?.role === "product")
    ?? assets.find(item => item.role === "product" && item.skuId === dossier.id);
  const references = [...new Set([product, ...preferred].filter(item => item !== undefined))];
  const reference = assets.find(item => item.role === "pacing" && item.skuId === dossier.id)
    ?? assets.find(item => item.role === "pacing");
  return { account, dossier, product, reference, references };
}

function nextStep(session: CreationSession, facts: ReturnType<typeof context>) {
  if (session.projectId) return { step: "done" as const, text: "脚本草稿已建立，可以进入项目审阅和生成分镜。" };
  if (!session.format) return { step: "route" as const, text: "请选择最接近你想做的视频玩法。" };
  if (!facts.product || (session.format === "remake" && !facts.reference)) {
    return { step: "assets" as const, text: !facts.product ? "请先给这个商品上传一张商品原图。"
      : "参考广告改编需要参考视频。请先在素材库上传并标为参考视频，再回来继续。" };
  }
  const question = skills.clarify.run(session.format, session.inputs);
  if (question) return { step: "answer" as const, text: question.text, label: question.label, key: question.key };
  return { step: "confirm" as const, text: "两套创意使用刚才确认的资料。选一套后，我会建立脚本草稿。",
    concepts: skills.concepts.run(session.format, facts.dossier, session.inputs) };
}

function response(session: CreationSession, facts = context(session)) {
  return { session, ...nextStep(session, facts), mode: "mock" as const,
    bindings: [...facts.references.map(item => item.name), ...(session.format === "remake" && facts.reference ? [facts.reference.name] : [])] };
}
export type AgentResponse = ReturnType<typeof response>;

export type AgentCommand =
  | { type: "start"; accountId: string; skuId: string; brief: string; refs?: string[] }
  | { type: "resume" }
  | { type: "route"; format: Format }
  | { type: "answer"; text: string }
  | { type: "confirm"; concept: number };

function readSession(id: string) {
  const row = store().prepare("SELECT payload FROM creation_sessions WHERE id=?").get(id) as { payload: string } | undefined;
  if (!row) throw new Error("找不到这次对话，请重新开始");
  return JSON.parse(row.payload) as CreationSession;
}

export function runCreationAgent(id: string, revision: number, command: AgentCommand): AgentResponse {
  const db = store();
  return db.transaction(() => {
    if (command.type === "start") {
      const existing = db.prepare("SELECT 1 FROM creation_sessions WHERE id=?").get(id);
      if (existing) return response(readSession(id));
      const format = skills.routeBrief.run(command.brief);
      const session: CreationSession = { id, accountId: command.accountId, skuId: command.skuId, revision: 1,
        inputs: format ? skills.clarify.extract(format, command.brief) : {},
        format, refs: command.refs, messages: [{ role: "operator", text: command.brief }] };
      const facts = context(session);
      const type = session.format ? `我建议从「${formats[session.format].label}」开始。你可以切换玩法。` : "这句话还不足以确定一种玩法。";
      session.messages.push({ role: "assistant", text: type, skill: skills.routeBrief.id });
      db.prepare("INSERT INTO creation_sessions VALUES (?, ?)").run(id, JSON.stringify(session));
      recordSkill(id, skills.routeBrief, format ? "成功" : "需补充", type);
      const result = response(session, facts);
      recordNext(result);
      return result;
    }
    const session = readSession(id);
    const facts = context(session);
    if (command.type === "resume" || session.projectId) return response(session, facts);
    if (session.revision !== revision) throw new Error("这次对话已在另一个窗口更新，请重新打开");
    const step = nextStep(session, facts);
    if (command.type === "route") {
      if (session.format === command.format) return response(session, facts);
      recordSkill(id, skills.routeBrief, "成功", `运营选择 ${formats[command.format].label}`);
      session.format = command.format;
      session.inputs = {};
      session.messages.push({ role: "operator", text: `改用「${formats[command.format].label}」` });
    } else if (command.type === "answer" && step.step === "answer") {
      recordSkill(id, skills.clarify, "成功", `收到补充资料：${step.label}`);
      session.inputs[step.key] = command.text;
      session.messages.push({ role: "assistant", text: step.text, skill: skills.clarify.id }, { role: "operator", text: command.text });
    } else if (command.type === "confirm" && step.step === "confirm" && session.format) {
      const concept = step.concepts.find(item => item.id === command.concept);
      if (!concept) throw new Error("请选一个现有创意");
      const format = session.format;
      const { dossier } = facts;
      const brief = session.messages[0]?.text ?? "";
      const scriptDossier = dossier.evidence ? dossier : { ...dossier, claims: "" };
      const script = seedScript(format, session.inputs, scriptDossier, facts.account.language);
      script[0].action = `${concept.direction} ${script[0].action}`.slice(0, 600);
      const draft = saveProduction({ id, accountId: session.accountId, skuId: session.skuId, format,
        title: `${facts.dossier.name} · ${formats[format].label}`.slice(0, 120),
        creative: {
          code: "creation-assistant",
          angle: `创作目标：${brief}。已选开场：${concept.direction}`.slice(0, 700),
          skuFacts: dossier.facts.slice(0, 1400), sourcedClaim: dossier.evidence ? dossier.claims.slice(0, 800) : "",
          commentTopic: "", quotes: [],
          ...(format === "remake" && {
            referenceName: facts.reference!.name,
            cuts: [session.inputs.opening, session.inputs.middle, session.inputs.ending].map(value => value.slice(0, 100)),
          }),
        },
        refs: [...facts.references.map(item => item.id), ...(format === "remake" ? [facts.reference!.id] : [])], inputs: session.inputs,
        script: script.map(beat => ({ action: beat.action.slice(0, 600), lineA: beat.lineA.slice(0, 1400), lineB: beat.lineB.slice(0, 600) })), shots: [] }, 0);
      recordSkill(id, skills.concepts, "已确认", `选用「${concept.title}」，已建脚本草稿`);
      session.projectId = draft.id;
      session.messages.push({ role: "operator", text: `确认「${concept.title}」` },
        { role: "assistant", skill: skills.concepts.id, text: `用「${concept.title}」建立了脚本草稿。` });
    } else {
      throw new Error("请先完成当前对话步骤");
    }
    session.revision += 1;
    if (session.messages.length > 30) session.messages.splice(1, session.messages.length - 30);
    db.prepare("UPDATE creation_sessions SET payload=? WHERE id=?").run(JSON.stringify(session), id);
    const result = response(session, facts);
    recordNext(result);
    return result;
  }).immediate();
}

function recordNext(result: AgentResponse) {
  if (result.step === "answer" || result.step === "assets") recordSkill(result.session.id, skills.clarify, "需补充", result.text);
  if (result.step === "confirm") recordSkill(result.session.id, skills.concepts, "成功", "已给出两套开场方案，等待运营选择");
}

export function reviseAgentShot(id: string, revision: number, shotId: string, instruction: string, apply: boolean,
  motion?: keyof typeof motions, framing?: "fit" | "crop" | "blur") {
  const draft = readProduction(id);
  if (draft.revision !== revision) throw new Error("草稿已更新，请重新打开后再修改镜头");
  const proposed = skills.reviseShot.run(draft, shotId, instruction);
  if (framing) proposed.framing = framing;
  const original = draft.shots.find(shot => shot.id === shotId)!;
  const next = { ...draft, shots: draft.shots.map(shot => shot.id === shotId ? proposed : shot) };
  if (motion && !next.studio) next.studio = defaultStudio(draft, []);
  if (next.studio && (motion || next.studio.shots[shotId])) {
    const studio = studioShot(draft, original);
    const before = shotLines(original, draft.script);
    const after = shotLines(proposed, draft.script);
    next.studio = { ...next.studio, shots: { ...next.studio.shots,
      [shotId]: { ...studio,
        frame: { ...studio.frame, ...(proposed.direction !== original.direction && { notes: proposed.direction }),
          ...(framing && { framing }) },
        motion: motion ? { ...studio.motion, move: motion } : studio.motion,
        voice: { ...studio.voice,
          lineA: after.lineA === before.lineA ? studio.voice.lineA : after.lineA,
          lineB: after.lineB === before.lineB ? studio.voice.lineB : after.lineB },
      },
    } };
  }
  if (apply) return { draft: saveProduction(next, revision) };
  parseProduction(next);
  return { shot: proposed, motion, skill: skills.reviseShot.id };
}
