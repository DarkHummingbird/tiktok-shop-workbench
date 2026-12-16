import type { Format } from "./compiler";
import type { Production } from "./storyboard";

// Each row describes one beat. Pick the payoff last even in a short cut.
const patterns = {
  ugc: [
    ["自拍交代使用困难","近景指出问题发生的位置","展示使用前的现场","让商品进入画面，准备示范"],
    ["正面完整做一次使用动作","特写动作落点，保持完成状态","换景别交代商品与周围物品的比例","回到使用者的即时反应"],
    ["展示使用后的现场，回应开头","切到已核实的商品细节","体验者示意商品所在位置","最后留出商品页入口，禁止虚构按钮或促销"],
  ],
  remake: [
    ["按参考开场展示自有商品","从局部切到正面全貌","交代商品与人物的比例","把视线引向第一处细节"],
    ["展示第一处已核实细节","切到另一处有依据的细节","正面近景交代结构关系","回到主体完整轮廓"],
    ["还原开头的构图变化","让人物手势引导视线","清理遮挡，突出主体轮廓","只在最后正面定格，留出转化空间"],
  ],
  drama: [
    ["人物开始执行目标","特写目标物的初始状态","主角发现异动，视线移向阻碍"],
    ["阻碍打断进行中的动作","切到主角的即时反应","人物看向可用的商品"],
    ["按脚本启动解决动作，仅做一次","特写动作完成后的道具位置","接着完成剩余操作，展示结果","展示原商品细节，延续使用后的状态"],
    ["用成果回应开场阻碍","交代对方反应和成果位置","主角回应对方，落在商品与成果同框"],
  ],
  skit: [
    ["建立两人站位和误会","提问者寻找线索","听者观察提问者","视线落到反转线索，暂不揭晓"],
    ["按台词指出线索，注意说话人","切到被指出的人和手中道具","听者停顿后反应"],
    ["揭晓道具归属","特写持有者和商品外观","另一人用表情回应","回到双人同框，保持原持有人"],
  ],
} satisfies Record<Format,string[][]>;

export function shotPurpose(format:Format, beat:number, part:number, count:number) {
  const row = patterns[format][beat];
  if (!row) return "";
  if (part===0 || count===1) return row[0];
  if (part===count-1) return row[row.length-1];
  return row[part] ?? "展示已完成动作的另一处细节";
}

export function sequencePlan(draft:Pick<Production,"format"|"shots">) {
  let start = 0;
  return draft.shots.map((shot,i)=>{
    const group = draft.shots.filter(s=>s.beat===shot.beat);
    const purpose = shotPurpose(draft.format,shot.beat,group.indexOf(shot),group.length);
    const from = start;
    start += shot.seconds;
    return { number:i+1, from, to:start, purpose };
  });
}

export const continuityGuide = "同一物品不要凭空增加或复原，换手、转交必须拍到过程。遵守饮品冷热、包装和人物左右手。按台词区分说话人与听者。每镜必须有新的可见信息，禁止连续定格、重复表演、虚构文字和标识。每镜最多一个运镜。分段节奏仅作建议，以核实资料、脚本和锁定台词为准。";
