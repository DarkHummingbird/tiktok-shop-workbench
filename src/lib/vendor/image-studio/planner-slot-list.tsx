/* china-luo/ImageStudioRemasteredVersion @ d3622ac, AmazonPlanner.tsx and plannerHelpers.ts. MIT.
   Extracted listing cards; local image availability and callbacks are injected. */
import Image from "next/image";

function getPlanSummary(planMarkdown: string) {
  const lines = planMarkdown
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/^\s*[-*]\s*/, '')
        .trim(),
    )
    .filter(Boolean)
  return lines[0] ?? ''
}

export function PlannerSlotList({ imagePlans, selectedPlanIndex, batchSelectedIndexes, toggleBatchPlan, selectPlan, thumbnails, mediaUrl, disabled }: {
  imagePlans: {slot: string; label: string; planMarkdown: string; negativePrompt?: string}[];
  selectedPlanIndex: number;
  batchSelectedIndexes: number[];
  toggleBatchPlan: (index: number) => void;
  selectPlan: (index: number) => void;
  thumbnails: Record<string, string>;
  mediaUrl: (id: string) => string;
  disabled: boolean;
}) {
  return <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
{imagePlans.map((plan, index) => {
                  const isSelected = selectedPlanIndex === index
                  const thumbImageId = thumbnails[plan.slot]
                  return (
                    <div key={`${plan.slot}-${index}`} className="relative">
                      <input
                        type="checkbox"
                        disabled={disabled}
                        checked={batchSelectedIndexes.includes(index)}
                        onChange={() => toggleBatchPlan(index)}
                        aria-label={`选择 ${plan.slot} 批量生成`}
                        className="absolute left-3 top-3.5 z-10 h-4 w-4 accent-[var(--accent)]"
                      />
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`${plan.slot} · ${plan.label}`}
                        disabled={disabled}
                        onClick={() => selectPlan(index)}
                        className={`w-full rounded-xl border p-3 pl-9 text-left transition ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]'
                            : 'border-[var(--line)] bg-[var(--surface-solid)] hover:border-[var(--line-strong)] hover:bg-[var(--surface-inset)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                                  isSelected
                                    ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)]'
                                    : 'bg-[var(--surface-inset)] text-[var(--text-2)]'
                                }`}
                              >
                                {plan.slot}
                              </span>
                              <span className="truncate text-sm font-semibold text-[var(--text-1)]">{plan.label}</span>
                              {isSelected && (
                                <span className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  当前
                                </span>
                              )}
                              {thumbImageId && (
                                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-900">已完成</span>
                              )}
                            </div>
                            <div className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                              {getPlanSummary(plan.planMarkdown)}
                            </div>
                          </div>
                          {thumbImageId && <Image src={mediaUrl(thumbImageId)} alt={`${plan.slot} 缩略图`} width={52} height={52} unoptimized className="rounded object-cover" />}
                        </div>
                        <div className="mt-2 line-clamp-2 rounded-lg bg-[var(--surface-inset)] px-2 py-1 text-[11px] leading-relaxed text-[var(--text-3)]">
                          排除项：{plan.negativePrompt || '未提供'}
                        </div>
                      </button>
                    </div>
                  )
                })}
  </div>;
}
