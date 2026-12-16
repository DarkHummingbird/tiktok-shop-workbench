import type { ReactNode } from "react";
/* AtlasCloudAI/atlas-marketing-studio @ 18ec178, drama-studio/page.tsx. MIT.
   The storyboard map/card JSX is extracted; data, callbacks and local limits are injected. */
import { Film, Loader2, Video } from "lucide-react";
import { StatusChip } from "./status-chip";

type Segment = {
  i: number; durationSec: number; cast: string[]; product: boolean; productDisabled: boolean;
  hook?: string; scene: string; action: string; dialogue: string; dialogueB?: string;
};
type ShotState = { img: 'idle' | 'run' | 'done' | 'fail'; vid: 'idle' | 'run' | 'done' | 'fail'; imgUrl?: string; vidUrl?: string; err?: string };

export function AtlasShotCards({ script, shots, productAssets, busy, assetsReady, setSegDuration, setSegProduct, editSeg, genOneShot, selectShotVersion, costPreview, activeIndex, canGenerate }: {
  activeIndex?: number;
  canGenerate?: (index: number) => boolean;
  script: { segments: Segment[]; characters: { key: string; name: string }[] };
  shots: ShotState[]; productAssets: { url: string }[]; busy: "all" | "assets" | null; assetsReady: boolean;
  setSegDuration: (index: number, seconds: number) => void;
  setSegProduct: (index: number, useProduct: boolean) => void;
  editSeg: (index: number, field: "scene" | "action" | "dialogue" | "dialogueB", value: string) => void;
  costPreview?: (index: number) => ReactNode;
  selectShotVersion: (index: number) => void;
  genOneShot: (index: number) => void;
}) {
  const locale: string = "zh";
  const ACCENT = "var(--shop-accent, #2d694d)";
  const VIDEO_DURATIONS = Array.from({ length: 15 }, (_, index) => index + 1);
  return (
            <div className="space-y-2">
              {(script.segments || []).map((seg, i) => {
                if (activeIndex !== undefined && activeIndex !== i) return null;
                const st = shots[i];
                return (
                  <div key={i} className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                      <span className="text-xs rounded-full px-2 py-0.5 bg-white/5 border border-white/10" style={{ color: ACCENT }}>{locale === 'zh' ? `场景 ${seg.i}` : `Scene ${seg.i}`}</span>
                      {/* 每段时长:AI 给建议值,用户可微调 */}
                      <select aria-label={`场景 ${seg.i} 时长`} disabled={busy !== null} value={seg.durationSec || 8} onChange={(e) => setSegDuration(i, Number(e.target.value))} className="appearance-none bg-white/[0.06] rounded px-1.5 py-0.5 text-xs text-white/80 focus:outline-none focus:ring-1 focus:ring-[#7036F0]" title={locale === 'zh' ? '本段时长(秒),AI 规划可微调' : 'Scene duration (s), AI-planned & adjustable'}>{VIDEO_DURATIONS.map((d) => <option key={d} value={d}>{d}s</option>)}</select>
                      {/* 出场角色(对应定妆图参考) */}
                      {(seg.cast || []).map((k) => {
                        const c = script.characters?.find((x) => x.key === k);
                        return c ? <span key={k} className="text-xs rounded-full px-1.5 py-0.5 bg-[#7036F0]/15 border border-[#7036F0]/30 text-white/70">{c.name}</span> : null;
                      })}
                      {/* 产品出镜开关:仅在上传了产品图时显示;点亮的段合成时带产品图作参考锁一致性 */}
                      {productAssets.some((p) => p.url) && (
                        <button type="button" onClick={() => setSegProduct(i, !seg.product)} disabled={busy !== null || seg.productDisabled} aria-pressed={seg.product} title={locale === 'zh' ? '该段是否出现产品(点击切换);点亮时用你上传的产品图锁一致性' : 'Toggle product in this shot; when on, uses your uploaded product image'} className={`text-xs rounded-full px-1.5 py-0.5 border transition ${seg.product ? 'bg-[#7036F0]/20 border-[#7036F0]/50 text-white' : 'bg-white/5 border-white/10 text-white/40'}`}>🛍️ {locale === 'zh' ? '产品' : 'Product'}</button>
                      )}
                      {seg.hook && <span className="text-xs text-white/40">💡 {seg.hook}</span>}
                      {st && <StatusChip icon={<Video className="w-3 h-3" />} label={locale === 'zh' ? '图片' : 'Image'} s={st.img} />}
                      {st && <StatusChip icon={<Film className="w-3 h-3" />} label={locale === 'zh' ? '视频' : 'Video'} s={st.vid} />}
                    </div>
                    <div className="grid grid-cols-2 gap-3 my-2">
                      <label className="grid gap-1 text-sm">首帧画面
                        <textarea aria-label={`场景 ${seg.i} 构图`} disabled={busy !== null} maxLength={600} rows={2} value={seg.scene}
                          onChange={e => editSeg(i, 'scene', e.target.value)} placeholder="参考分镜填写画面构图" />
                      </label>
                      <label className="grid gap-1 text-sm">动作与运镜（可选）
                        <textarea aria-label={`场景 ${seg.i} 动作`} disabled={busy !== null} maxLength={600} rows={2} value={seg.action}
                          onChange={e => editSeg(i, 'action', e.target.value)} placeholder="补充动作或镜头移动要求" />
                      </label>
                      <label className={seg.dialogueB === undefined ? "col-span-2 grid gap-1 text-sm" : "grid gap-1 text-sm"}>
                        {seg.dialogueB === undefined ? "本镜配音台词" : "配音台词 A"}
                        <input aria-label={`场景 ${seg.i} 台词`} disabled={busy !== null} maxLength={1400} value={seg.dialogue}
                          onChange={e => editSeg(i, 'dialogue', e.target.value)} />
                      </label>
                      {seg.dialogueB !== undefined && <label className="grid gap-1 text-sm">配音台词 B
                        <input aria-label={`场景 ${seg.i} 台词 B`} disabled={busy !== null} maxLength={600} value={seg.dialogueB}
                          onChange={e => editSeg(i, 'dialogueB', e.target.value)} />
                      </label>}
                    </div>
                    {costPreview?.(i)}
                    <div className="mt-2 flex items-center gap-2 flex-wrap">
                      <button type="button" onClick={() => genOneShot(i)} disabled={canGenerate?.(i) === false || !assetsReady || busy === 'all' || busy === 'assets' || st?.img === 'run' || st?.vid === 'run'} title={!assetsReady ? '请先准备素材' : ''} className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg disabled:opacity-40 transition" style={{ background: ACCENT, color: '#fff' }}>
                        {(st?.img === 'run' || st?.vid === 'run') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Video className="w-3.5 h-3.5" />}
                        {st?.vid === 'done' ? (locale === 'zh' ? '重新生成' : 'Regenerate') : (st?.img === 'fail' || st?.vid === 'fail') ? (locale === 'zh' ? '重试本镜' : 'Retry') : (locale === 'zh' ? '生成本镜' : 'Generate')}
                      </button>
                      {st?.vid === 'done' && !!st?.vidUrl && <span className="text-xs text-emerald-400">✓ {locale === 'zh' ? '已完成' : 'Done'}</span>}
                      {st?.vid === "done" && st.vidUrl && <button type="button" disabled={busy !== null} onClick={() => selectShotVersion(i)}>选用此版到剪辑</button>}
                      {st?.err && <span className="text-xs text-red-400 truncate max-w-[55%]" title={st.err}>{st.err}</span>}
                    </div>
                    {st?.vid === 'done' && st.vidUrl && (
                      <video src={st.vidUrl} poster={st.imgUrl} controls playsInline aria-label={`场景 ${seg.i} 视频预览`} className="mt-2 w-full max-w-[220px] rounded-lg border border-white/10 bg-black" />
                    )}
                  </div>
                );
              })}
            </div>
  );
}
