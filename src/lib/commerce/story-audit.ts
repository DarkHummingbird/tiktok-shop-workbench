import { shotLedger } from "./director-plan";
import { requestedMoves, requests } from "./camera";
import { observedState } from "./continuity";
import { productRules, type ProductContext, type RuleSet } from "./product-rules";
import type { Production } from "./storyboard";

type Place = "脚本" | "分镜";
type Field = "画面" | "台词 A" | "台词 B" | "预期结尾" | "首帧" | "运镜" | "返工要求" | "配音 A" | "配音 B";
export type Finding = {
  place: Place; index: number; field: Field; phrase: string; reason: string;
  blocking: boolean; replacement?: string;
};
export type TextEdit = Pick<Finding,"place"|"index"> & { before: string; after: string; syncFrame?: boolean };
type State = { lid?: "open" | "closed"; source?: string; owner?: string; hand?: string; prop?: string; heldBy?: string };

const negative = /不要|禁止|不允许|不展示|不添加|不可|不得|避免|无需|不用|没有|尚未|还没|未曾|不再|别再|不重复|跳过|不必|不需|去掉|删除|取消|并非|不能|不拍|切勿|未打开|未拧开|未开盖|已取消|不使用|不涉及|不撕|不拆|不拧|不开袋|不打开|未撕/;
const closed = /(?:瓶盖|旋盖|盖子).{0,6}(?:紧闭|盖好|拧紧|拧回|旋回|没开|还未|未开|未拧|尚未|没打开|未打开)|(?:盖上|盖回|拧回|旋回|盖好|拧紧|没打开|未拧开|未打开)(?:瓶盖|旋盖|盖子)|尚未开盖/;
const opened = /(?:瓶盖|旋盖|盖子).{0,8}(?:已开|打开|拧下|取下|放在|放到|在桌上|已放)|(?:打开|拧开|旋开|拧下|取下)(?:[一-龥]{0,6})?(?:瓶盖|旋盖|盖子)|已开盖/;
const opening = /(?<!已)(?<!已经)(?<!完成)(?:再一次|再次|重新|又一次|又|再)?(?:用力|缓缓|轻轻|慢慢|顺手)?(?:(?:拧开|旋开|拧下|打开)(?:[一-龥]{0,6}?)?(?:瓶盖|旋盖|盖子)|开瓶盖|开盖)/;
const tear = /撕开(?:商品)?(?:包装袋|包装|袋子|袋口|袋)|拆开包装袋|开袋/;
const changeScene = /另一瓶|第二瓶|换一瓶|新的一瓶|另一件|另一只|换一只|回放|倒叙|闪回|重新演示/;
const parts = (text: string) => text.split(/(?:[，。；,;！!\n]|然后|随后|接着|改为|改成|但是|而是|但要)+/).map(s => s.trim()).filter(Boolean);

function advance(state: State, text: string, source: string) {
  if (closed.test(text)) Object.assign(state,{ lid:"closed", source });
  else if (!negative.test(text) && !/准备|正要|即将|打算/.test(text) && opened.test(text)) Object.assign(state,{ lid:"open", source });
  if (negative.test(text)) return;
  const recipient = text.match(/(?:递给|交给|递到)\s*([A-Z甲乙丙])/i)?.[1]
    ?? text.match(/([A-Z甲乙丙])\s*(?:已经|已)?接(?:过|住|稳)/i)?.[1];
  if (recipient && /杯/.test(text)) {
    state.owner = recipient;
    state.heldBy = source;
    state.hand = undefined;
  } else if (/放下|放回|松手/.test(text)) state.owner = undefined;
  const hand = text.match(/([左右]手)(?:仍|正|紧紧|继续)?(?:拿着|握住|握着|持|握|拿起|拿|扶着)(?:同一只|同一个|这只|这款)?(?:冷萃|咖啡|玻璃)?(瓶|杯)/);
  if (hand) Object.assign(state,{ hand: hand[1], prop: hand[2], heldBy: source });
  else if (/放下|松手|递给|交给|换手|转交/.test(text)) { state.hand = undefined; state.prop = undefined; }
}

function inspect(text: string, rules: RuleSet, start: State, place: Place, index: number, field: Field, out: Finding[]) {
  const source = place === "脚本" ? `第 ${index+1} 段` : `第 ${index+1} 镜`;
  const state = { ...start };
  for (const part of parts(text)) {
    if (changeScene.test(part)) { state.lid = undefined; state.hand = undefined; state.owner = undefined; }
    if (negative.test(part)) {
      if (closed.test(part)) advance(state, part, source);
      continue;
    }
    function add(match: RegExp | string, reason: string, replacement?: string, blocking = true) {
      const phrase = typeof match === "string" ? (part.includes(match) ? match : "") : part.match(match)?.[0];
      if (!phrase) return;
      out.push({ place,index,field,phrase,reason,blocking,
        ...(replacement && field === "画面" && { replacement }) });
    }
    for (const term of rules.banned) add(term, "商品档案已禁止这个动作，请换成核实过的展示方式");
    if (rules.pack && rules.pack !== "bag" && !/外袋|外包装|内袋|小袋|封膜|撕膜|配料包|赠品/.test(part)) {
      add(tear, `档案为${rules.label}，未核实袋装或撕口`,
        part.includes("开袋实物") ? "商品" : rules.pack === "bottle"
          ? (state.lid === "open" ? "稳住瓶身" : "展示瓶身") : "展示原包装");
    }
    if (rules.pack && rules.pack !== "bottle" && !/内瓶|附赠|另取/.test(part))
      add(/拧开瓶盖|打开瓶盖|旋开瓶盖|拧下瓶盖/, `档案为${rules.label}，未核实瓶盖`, "展示原包装");
    if (rules.noZip) add(/拉开拉链|拉上拉链|拉动拉链|展示拉链/, "档案明确无拉链", "展示面料细节");
    if (rules.noButton) add(/解开纽扣|扣上纽扣|展示纽扣/, "档案明确无纽扣", "展示面料细节");
    if (rules.unpowered) add(/插上电源|连接电源|接通电源|插电启动|按下电源键/, "档案明确无需通电", "展示手动操作");
    if (rules.front) add(/(?:转身)?展示(?:背面|背部|后背)(?:绣花|图案)?|拍摄(?:背面|背部|后背)/, "档案只核准正面", "展示正面细节");
    if (field === "画面" || field === "运镜" || field === "返工要求") {
      if (state.lid === "open" && !/盖回|拧回|重新盖/.test(part)) {
        add(/(?:准备|正要|打算)(?:开启|开盖)|(?:旋盖|瓶盖).{0,5}对准瓶口/,
          (state.source ?? "上镜") + "已经打开，请延续开盖后的状态，保持盖子原位",undefined,false);
        if (!/开盖的|开盖后|开盖状态/.test(part) || /再次|重新|又一次/.test(part)) add(opening, (state.source ?? "上镜") + "已开盖，请保持开盖状态，改为动作结果或下一步准备，不要盖回", "展示已打开的瓶口");
      }
      if (state.lid === "open" && !/盖回|拧回|盖上|重新盖|拧紧/.test(part))
        add(/(?:旋盖|瓶盖|盖子)(?:又|已|重新)?(?:紧闭|闭合|盖好)/, (state.source ?? "上镜") + "已开盖，当前描述又显示关闭，请核对是否漏拍盖回过程", undefined, false);
      if (state.lid === "closed" && !opening.test(part))
        add(/倒入|倒进|倒出|倾倒/, (state.source ?? "上镜") + "瓶盖仍关闭，请先补开盖动作或换版", undefined, false);
      if (state.owner && /杯/.test(part) && !/换手|接回|取回|交还/.test(part)) {
        const actor = part.match(/([A-Z甲乙丙])\s*(?:再|又|再次)?(?:把|将|递出|拿着|握住|手持)/i)?.[1];
        if (actor && actor !== state.owner)
          add(actor, `${state.heldBy}杯子已交给 ${state.owner}，请核对物品归属或补交还动作`, undefined, false);
      }
      const current = { ...state };
      advance(current, part, source);
      if (current.hand && state.hand && current.prop === state.prop && current.hand !== state.hand && !/换手|转到|换到/.test(part))
        add(current.hand, `${state.heldBy}用${state.hand}持${state.prop}，请确认是否需要补换手动作`, undefined, false);
      Object.assign(state,current);
    }
  }
  return state;
}

// Track script and shot order independently. A selected version's actual ending
// supersedes planned text. Never infer a physical state from voiceover.
export function auditStory(draft: Production, product: ProductContext, repair?: { id: string; text: string }) {
  const rules = productRules(product);
  const findings: Finding[] = [];
  let state: State = {};
  const spoken = new Set<string>();
  draft.script.forEach((beat,i) => {
    if (draft.director) {
      for (const [key,field] of [["lineA","台词 A"],["lineB","台词 B"]] as const) {
        const promises = beat[key].match(/防烫|防漏|保温|防水|不怕烫|零添加|零糖|无糖|不缩水|不起球|永久保修|终身保修/g);
        for (const term of new Set(promises)) {
          if (!product.facts.includes(term)) findings.push({place:"脚本",index:i,field,phrase:term,
            reason:"商品事实未列出此能力，请核对证据，无法确认时删去相关承诺",blocking:false});
        }
        for (const phrase of beat[key].split(/[。！？!?]/).map(s=>s.trim()).filter(s=>s.length>=5)) {
          if (spoken.has(phrase)) findings.push({place:"脚本",index:i,field,phrase,
            reason:"和前面台词重复，确认是否需要回扣，或换成新信息",blocking:false});
          spoken.add(phrase);
        }
      }
    }
    state = inspect(beat.action,rules,state,"脚本",i,"画面",findings);
    inspect(beat.lineA,rules,{},"脚本",i,"台词 A",findings);
    inspect(beat.lineB,rules,{},"脚本",i,"台词 B",findings);
  });
  state = {};
  const cold = /冰咖啡|冰饮|加冰|冰杯|冰镇/.test([product.facts,...draft.script.map(b=>b.action)].join(" "));
  const names = [draft.inputs.actorA,draft.inputs.actorB].filter(Boolean);
  let held: { person:string; index:number } | undefined;
  draft.shots.forEach((shot,i) => {
    if (shot.handoff) {
      state = {};
      for (const part of parts(observedState(shot.handoff))) advance(state,part,"上镜实况");
    }
    const previous = draft.shots[i-1];
    const text = shot.direction.trim();
    const flag = (phrase:string,reason:string) => findings.push({
      place:"分镜", index:i, field:"画面", phrase, reason, blocking:false,
    });
    if (previous && text.replace(/[，。！？、\s]/g,"") === previous.direction.replace(/[，。！？、\s]/g,"")
        && !changeScene.test(text))
      flag(text.slice(0,40), "与上一镜画面相同，合计 "+(previous.seconds+shot.seconds)+" 秒，请核对是否有意停留");
    if (cold && /热气腾腾|热气升腾|冒着热气|升起热气/.test(text) && !/没有热气|无热气|不冒|热水|蒸汽机|煮沸/.test(text))
      flag("热气","前文为冰饮，请核对是否混入热饮画面");
    if (changeScene.test(text) || shot.handoff || /放下|放回|递给|递向|交给|接回|接过|交还|两只|各自/.test(text)) held = undefined;
    if (new Set(requests(text).flatMap(requestedMoves)).size>1)
      findings.push({place:"分镜",index:i,field:"画面",phrase:"多种运镜",reason:"一镜仅支持一种运镜，请保留一个运镜或拆镜",blocking:true});
    const reference = text.match(/\b(?:presenter|product|scene|asset)\d+\b/i);
    if (reference) findings.push({ place:"分镜",index:i,field:"画面",phrase:reference[0],
      reason:"画面混入素材编号，请改为具体人物或物品",blocking:true,
      ...(shot.refs.includes(reference[0]) && /^(presenter|product|scene)/.test(reference[0]) &&
        {replacement:reference[0].startsWith("presenter")?"出镜人":reference[0].startsWith("product")?"商品":"场景"}) });
    if (held && text.split(/[，。；,;]/).some(part=>/空无一物|两手空空|手中重新出现/.test(part) && part.includes(held!.person)))
      flag(held.person, `第 ${held.index+1} 镜由${held.person}持杯，请检查杯子是否凭空消失或出现`);
    if (names.length===2 && shot.dialogue) {
      for (const [idx,name] of names.entries()) {
        const line = idx===0 ? shot.dialogue.lineA : shot.dialogue.lineB;
        const other = names[1-idx];
        if (line && other && text.includes(line) && text.split(line)[0].split(/[，。]/).at(-1)?.includes(other)
            && /质问|反问|说道|说着/.test(text)) flag(other,`台词由${name}说出，请核对画面中的发言人`);
      }
    }
    if (state.lid===undefined && rules.pack==="bottle" && !shot.handoff &&
        draft.script.some(b=>opening.test(b.action)) && !opening.test(text) &&
        /(?:倒入|倒进|倒出|注入|倾倒)/.test(text) && !/准备|不要|不再|已经|已倒/.test(text)
        && !draft.shots.slice(0,i).some(s=>opening.test(s.direction) || /倒入|倒进|倒出|注入|倾倒/.test(s.direction) && !s.direction.includes("准备")))
      flag("倾倒","脚本有开盖动作，分镜未交代开盖，请核对是否省略了步骤");
    const holder = names.find(name=>{
      const pos = text.lastIndexOf(name);
      if (pos < 0) return false;
      const fragment = text.slice(pos+name.length).split(/[。；]/)[0];
      const action = fragment.match(/^(?:的)?(?:[左右]手|手中|手持|举起|拿着|握着|握住|端着|拿起|接过|把|将).{0,38}?杯/)?.[0];
      return action && !names.some(n=>action.includes(n));
    });
    if (holder) {
      if (held && held.person !== holder)
        flag(holder, `第 ${held.index+1} 镜由${held.person}持杯，本镜变为${holder}，请核对交接或是否有两只杯子`);
      held = {person:holder,index:i};
    }
    const start = state;
    const check = (text: string | undefined, field: Field) => inspect(text ?? "",rules,start,"分镜",i,field,findings);
    state = check(shot.direction,"画面");
    const config = draft.studio?.shots[shot.id];
    if (config) {
      if (!shot.handoff?.useTail && config.frame.notes !== shot.direction) check(config.frame.notes,"首帧");
      if (config.motion.notes !== shot.direction) check(config.motion.notes,"运镜");
      check(config.voice.lineA,"配音 A");
      check(config.voice.lineB,"配音 B");
    }
    check(shot.dialogue?.lineA,"台词 A");
    check(shot.dialogue?.lineB,"台词 B");
    if (repair?.id === shot.id) check(repair.text,"返工要求");
    check(shot.plannedEnd,"预期结尾");
    for (const part of parts(shot.plannedEnd ?? "")) advance(state,part,`第 ${i+1} 镜预期结尾`);
  });
  if (draft.director) shotLedger(draft).forEach((row,index)=>{
    for (const warning of row.warnings) findings.push({place:"分镜",index,field:"画面",phrase:"持物连续性",reason:warning,blocking:false});
  });
  return findings;
}

export function locationOf(issue: Finding) {
  return `第 ${issue.index+1} ${issue.place === "脚本" ? "段" : "镜"} · ${issue.field}「${issue.phrase}」${issue.reason}`;
}

export function applyTextEdits(draft: Production, edits: TextEdit[], reverse = false) {
  const next = structuredClone(draft);
  for (const edit of edits) {
    const { place, index } = edit;
    const [from,to] = reverse ? [edit.after,edit.before] : [edit.before,edit.after];
    if (place === "脚本") {
      if (next.script[index]?.action !== from) throw new Error("脚本已变化，请重新核对");
      next.script[index].action = to;
    } else {
      const shot = next.shots[index];
      if (shot?.direction !== from) throw new Error("分镜已变化，请重新核对");
      const spec = next.studio?.shots[shot.id];
      if (edit.syncFrame && spec?.frame.notes === from) spec.frame.notes = to;
      shot.direction = to;
    }
  }
  return next;
}

// One local pass per issue, then recheck the entire sequence. Never promote a
// candidate that introduces another conflict. No template fill or model retry.
export function planStoryRepair(draft: Production, product: ProductContext) {
  const issues = auditStory(draft,product);
  const edits: TextEdit[] = [];
  for (const item of issues) {
    const { place,index,phrase,replacement } = item;
    if (!replacement) continue;
    const before = place === "脚本" ? draft.script[index].action : draft.shots[index].direction;
    // An ambiguous occurrence might belong to a negated clause. Leave it to the operator.
    if (before.split(phrase).length !== 2) continue;
    // Do not splice a new verb into an unrecognised compound or a subordinate clause.
    const [prefix,suffix] = before.split(phrase);
    if (/(?:旋|拧|尝试|准备|正要|用力|旋转|试图|需要|撕|打开|正想|地|将|把)$/.test(prefix)
        || /^(?:的|着|了|后|之前|以前|动作)/.test(suffix)) continue;
    const prior = edits.find(e => e.place === place && e.index === index);
    const after = (prior?.after ?? before).replace(phrase,replacement);
    if (after.length > 600 || after === before) continue;
    if (prior) prior.after = after;
    else {
      const syncFrame = place === "分镜" && draft.studio?.shots[draft.shots[index].id]?.frame.notes === before;
      edits.push({place,index,before,after,...(syncFrame && {syncFrame:true})});
    }
  }
  const checked = edits.length ? auditStory(applyTextEdits(draft,edits),product) : issues;
  const safe = checked.length < issues.length && checked.every(issue => issues.some(old => JSON.stringify(old) === JSON.stringify(issue)));
  return { issues, edits: safe ? edits : [], remaining: safe ? checked : issues };
}
