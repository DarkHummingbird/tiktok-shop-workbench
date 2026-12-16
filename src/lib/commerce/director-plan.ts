import { observedState } from "./continuity";
import { defaultStudio } from "./studio";
import { sequencePlan } from "./sequence-plan";
import { shotLines, type Production, type Shot } from "./storyboard";

export const directors = { sales: "卖点分镜", cinema: "AI 分镜导演" };
export type Director = { skill: keyof typeof directors; seconds: number };
export function readDirector(value: unknown): Director {
  const {skill, seconds} = (value ?? {}) as Partial<Director>;
  if ((skill !== "sales" && skill !== "cinema") || typeof seconds !== "number" ||
      !Number.isInteger(seconds) || seconds < 4 || seconds > 90) throw new Error("请重新选择创作方式和时长");
  return {skill, seconds};
}

// Split only at complete sentences. A short line is never copied to pad a cutaway.
export function scheduleSpeech(draft: Production, shots: Shot[]) {
  return draft.script.flatMap((beat, index) => {
    const group = shots.filter(s => s.beat === index);
    if (!group.length) return [];
    const lines = group.map(() => ({lineA:"",lineB:""}));
    const phrases = (["lineA","lineB"] as const).flatMap(key =>
      beat[key].split(/(?<=[。！？!?])(?=[^。！？!?])|(?<=\.)(?=\s+[A-Z])/u).filter(Boolean).map(text => ({key,text})));
    phrases.forEach(({key,text}, i) => {
      const at = Math.floor(i * group.length / phrases.length);
      lines[at][key] += text;
    });
    return group.map((s, i) => group.length === 1 ? s : {...s, dialogue: lines[i]});
  });
}

type State = {
  scene?: string; held:Map<string,{owner:string; hand?:string}>; lid?: string; contents?: string; position?: string;
};
function describe(s: State) {
  const holders = [...s.held].map(([prop,h])=>h.owner+(h.hand ?? "")+"持"+prop);
  return [s.scene, s.position, ...holders, s.lid, s.contents].filter(Boolean).join("，");
}

// A conservative ledger of explicit on-screen actions. Dialogue is never evidence.
export function shotLedger(draft: Production) {
  const {actorA,actorB,setting,punchline} = draft.inputs;
  const people = [...new Set([actorA,actorB,draft.inputs.presenter,
    ...defaultStudio(draft,[]).cast.map(r=>r.name),...(draft.studio?.cast.map(r=>r.name) ?? [])].filter(Boolean))];
  const clue = punchline?.match(/你(左手|右手)/);
  let state: State = {scene:setting,held:new Map()};
  if (actorA && clue && /杯/.test(draft.inputs.setup)) state.held.set("杯",{owner:actorA,hand:clue[1]});
  return draft.shots.map((shot,index) => {
    const warnings = new Set<string>();
    function apply(text: string, explicit: boolean) {
      let lastActor:string|undefined;
      for (const clause of text.split(/[，。；,;\n]|(?=[左右双]手(?:持|握|拿|端|举|接))/)) {
        // “紧握杯子强调放在桌上” describes a claim, not a visible set-down.
        const part = clause.split(/强调|声称|解释说|回忆|说道|问道|说自己|台词[：:]/)[0];
        if (/切换场景|转场至|转场到|换景到/.test(part)) { state = {scene:part,held:new Map()}; lastActor=undefined; }
        if (/不要|不能|避免|禁止|准备|正要|打算/.test(part)) continue;
        if (/尚未|未曾|还没|没打开|未打开|没拧开|未拧开/.test(part)) {
          if (/瓶盖|旋盖|开盖/.test(part)) state.lid = "瓶盖关闭";
          continue;
        }
        const named = people.filter(n=>part.includes(n)).sort((a,b)=>part.lastIndexOf(b)-part.lastIndexOf(a))[0];
        const actor = /^[左右双]手/.test(part) ? lastActor : named;
        if (named) lastActor=named;
        if (actor && /站在|站到|站位|位于/.test(part) && /左侧|右侧/.test(part))
          state.position = actor + "在" + part.match(/左侧|右侧/)![0];
        if (/盖回|拧回|拧紧|盖上|盖.{0,3}(紧闭|未打开|尚未打开)/.test(part)) state.lid = "瓶盖关闭";
        if (/(拧开|打开|取下|拧下|旋开).{0,5}(瓶盖|旋盖)|已开盖|(瓶盖|旋盖).{0,6}(已开|取下|桌上|杯旁|旋开|拧开|放在)/.test(part)) state.lid = "瓶盖已开";
        if (/倒入|倒进|注入|已盛有/.test(part) && /杯/.test(part) && !/(倒入|倒进|注入)(冰块|冰粒)/.test(part))
          state.contents = "杯中已有饮品";
        if (/喝完|倒空/.test(part)) state.contents = "杯已空";
        if (/各自|两只杯|两个杯|另一只杯/.test(part)) {
          state.held.delete("杯");
          if (!explicit) warnings.add("出现多个道具，请分别核对持有人");
          continue;
        }
        const item = part.match(/杯(?!盖|口)|瓶(?!盖|口)|商品|盒|包装袋|针织衫|衣服|手机|雨伞|背包/)?.[0];
        const prop = item ?? (state.held.size===1 ? [...state.held.keys()][0] : undefined);
        if (!prop) continue;
        const receiver = people.find(n=>part.split(/递给|交给|还给|交到/)[1]?.includes(n));
        const hand = part.match(/[左右双]手/)?.[0];
        const prior = state.held.get(prop);
        if (receiver) {
          state.held.set(prop,{owner:receiver});
        } else if (actor && /接过|接稳|接住|取回/.test(part)) {
          state.held.set(prop,{owner:actor,hand});
        } else if (/放下|放回|放到|放在|放操作台/.test(part) && !/瓶盖|旋盖|盖子/.test(part)) {
          state.held.delete(prop);
        } else if (actor && item && /(?<!保)持|拿|握|攥|端|举起|举着|手中|手上/.test(part)) {
          if (!explicit && prior && actor!==prior.owner)
            warnings.add(prior.owner+"仍持"+prop+"，请补拍交接或核对"+actor+"的动作");
          else if (!explicit && hand && prior?.hand && hand!==prior.hand && !/换手|换到|转到/.test(part))
            warnings.add(actor+"上镜用"+prior.hand+"，请核对换手过程");
          state.held.set(prop,{owner:actor,hand:hand ?? (actor===prior?.owner ? prior.hand : undefined)});
        }
      }
    }
    const observed = shot.handoff && observedState(shot.handoff);
    if (observed) {
      state = {scene:shot.handoff?.scene,held:new Map()};
      apply(observed, true);
    }
    const start = observed || draft.shots[index-1]?.plannedEnd || describe(state);
    apply(shot.direction, false);
    if (shot.plannedEnd) apply(shot.plannedEnd, true);
    return {start, end:shot.plannedEnd || describe(state), warnings:[...warnings]};
  });
}

export function directorStart(draft: Production, shot: Shot) {
  if (!draft.director || shot.handoff) return [];
  const i = draft.shots.findIndex(s => s.id === shot.id);
  const start = draft.shots[i-1]?.plannedEnd || shotLedger(draft)[i]?.start;
  return start ? ["接续状态：" + start] : [];
}

export function directorSummary(draft: Production) {
  const ledger = shotLedger(draft);
  const schedule = sequencePlan(draft);
  const rows = draft.shots.map((shot,i) => {
    const {lineA,lineB} = shotLines(shot,draft.script);
    const voice = [lineA,lineB].filter(Boolean).join(" / ");
    const dense = /[一-龥]/.test(voice) ? voice.length > shot.seconds * 5 : voice.split(/\s+/).length > shot.seconds * 3;
    return {...ledger[i],...schedule[i],voice,dense};
  });
  const silent = rows.reduce((total,r) => total + (r.voice ? 0 : r.to-r.from),0);
  return {rows,silent};
}

// Only reschedule a speaker whose entire beat still follows the original split.
// Manual dialogue, independently recorded lines and custom voice settings win.
export function syncDirectedSpeech(before: Production, next: Production) {
  if (!before.director || !before.shots.length || before.script === next.script) return next;
  const old = new Map(scheduleSpeech(before,before.shots).map(s=>[s.id,s]));
  const revised = new Map(scheduleSpeech(next,next.shots).map(s=>[s.id,s]));
  const config = {...next.studio?.shots};
  const shots = next.shots.map(s=>{
    if (!s.dialogue || !old.has(s.id) || !revised.has(s.id)) return s;
    const dialogue = {...s.dialogue};
    for (const key of ["lineA","lineB"] as const) {
      if (next.script[s.beat][key]===before.script[s.beat][key]) continue;
      const group = before.shots.filter(t=>t.beat===s.beat);
      if (group.length<2 || !group.every(t=>t.dialogue && t.dialogue[key]===old.get(t.id)?.dialogue?.[key].trim())) continue;
      const value = revised.get(s.id)?.dialogue?.[key].trim();
      if (value===undefined) continue;
      const saved = config[s.id];
      if(saved && saved.voice[key]===dialogue[key]) config[s.id]={...saved,voice:{...saved.voice,[key]:value}};
      dialogue[key]=value;
    }
    return {...s,dialogue};
  });
  return {...next,shots,...(next.studio && {studio:{...next.studio,shots:config}})};
}
