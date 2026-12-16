export const motions = { push: "缓慢推近", pull: "缓慢拉远", still: "固定机位" } as const;
export type Move = keyof typeof motions;

// Limit the scope of a negative instruction to its own clause.
export function requests(text: string) {
  return text.split(/[，。；,;！!\n]|但是|改为|改成|而是|然后|但要|转而|随后|同时|并且|不过|但/u)
    .map(s => s.trim())
    .filter(s => s && !/(?:不要|不需要|无需|不用|禁止|切勿|不再|不能|不得|避免|不展示|不拍|不写|不承诺|不重复|不添加|不沿用|不推近|不拉远|跳过|去掉|删除|取消|移除)/u.test(s))
    .map(s => s.replace(/(?:未添加|未宣称|未出现|未展示|没有|无)(?:任何|竞品)?(?:容量或)?(?:防漏|功效|折扣|背面)(?:承诺|说明|标识|绣花|元素|图案|展示|暗示|或背面绣花)*/gu,""));
}

export function requestedMoves(part: string): Move[] {
  const moves: Move[] = [];
  if (/推近|推镜|(?:镜头|摄影机|相机).{0,4}(?:向前|往前|推进|拉近)/.test(part)) moves.push("push");
  if (/拉远|拉镜|由近及远|(?:镜头|摄影机|相机).{0,4}(?:向后|后退|推远|拉开)/.test(part)) moves.push("pull");
  if (/固定机位|机位不动|镜头固定|固定镜头/.test(part)) moves.push("still");
  return moves;
}

export function followCamera(direction:string, notes = ""): Move {
  return requests(direction+"。"+notes).flatMap(requestedMoves)[0] ?? "push";
}
