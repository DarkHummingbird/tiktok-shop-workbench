import { costAmount, costSources, type CostEstimate } from "@/lib/commerce/cost-estimate";

export function CostPreview({ estimate, simulation = false, label = "本次费用" }: {
  estimate?: CostEstimate; simulation?: boolean; label?: string;
}) {
  return <div aria-label={label}>
    <strong>{label} · {simulation ? "¥0.00（模拟）" : estimate ? "约 " + costAmount(estimate) : costAmount(undefined)}</strong>
    {estimate && <small>
      {simulation ? "。按真实 API 公开价参考约 " + costAmount(estimate) + "。" : "。"}
      {estimate.basis}。{estimate.usd && `汇率参考 1 USD = ${costSources.usdCny} 元（${costSources.fxDate}）。`}
      {estimate.source && <> <a href={estimate.source} target="_blank" rel="noreferrer">公开价依据</a> · 核对于 {estimate.pricingDate ?? costSources.pricingDate}。</>}
    </small>}
  </div>;
}
