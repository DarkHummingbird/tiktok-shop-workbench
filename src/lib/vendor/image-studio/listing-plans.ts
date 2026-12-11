/* china-luo/ImageStudioRemasteredVersion @ d3622ac, listingPlannerApi.ts. MIT.
   Extracted main/detail slot definitions and listing-response normalization.
   Transport/API and unrelated A+ request builders are intentionally outside this module. */
type TiktokDesignType = "main" | "detail";
type AmazonMarketplaceId = string;
type AmazonImageKind = "main" | "lifestyle" | "detail" | "scale" | "bundle" | "steps";
type ProductFields = { productTitle: string; category: string; brand: string; color: string;
  material: string; audience: string; packageIncludes: string; sellingPoints: string };
type ListingParseResult = { title: string; bullets: string[]; inferred: Partial<ProductFields> };
type PlannerApiPayload = {
  product?: Partial<Omit<ProductFields, "productTitle" | "packageIncludes" | "sellingPoints">> & { title?: string; packageIncludes?: unknown };
  sellingPoints?: unknown; seriesStyleGuide?: unknown;
  styleCandidates?: Partial<AmazonStyleCandidate>[]; imagePlans?: Partial<AmazonImagePlan>[];
};
type PlannerApiResult = { mode: "listing"; marketplaceId?: AmazonMarketplaceId; parsed: ListingParseResult;
  seriesStyleGuide: string; styleCandidates: AmazonStyleCandidate[]; plans: AmazonImagePlan[]; aPlusPlans: [] };

export interface AmazonStyleCandidate {
  label: string
  description: string
  prompt: string
  negativePrompt: string
}

export interface AmazonImagePlan {
  slot: string
  label: string
  kind?: AmazonImageKind
  planMarkdown: string
  prompt: string
  negativePrompt: string
}

const TIKTOK_MAIN_SLOTS = ['TTM01', 'TTM02', 'TTM03', 'TTM04', 'TTM05', 'TTM06'] as const
const TIKTOK_DETAIL_SLOTS = ['TTD01', 'TTD02', 'TTD03', 'TTD04', 'TTD05', 'TTD06', 'TTD07', 'TTD08'] as const

export const TIKTOK_MAIN_SLOT_GUIDE = [
  'TikTok Shop US main-image slot strategy:',
  '- TTM01: pure-white front compliance main image. Use #FFFFFF background, complete centered product, high-quality commercial photography, no extra props, no promotional elements. It may include one small real brand-name mark or real brand logo only when the brand is provided by the product facts or reference images; do not invent brand artwork.',
  '- TTM02: scroll-stopping hero product visual. Keep the real product as the dominant subject, using stronger lighting, angle, depth, and material polish for mobile thumbnail appeal. Keep the background clean and do not add text.',
  '- TTM03: realistic US lifestyle usage image. Show the product naturally used in a truthful everyday US scenario such as kitchen, bathroom, bedroom, car, outdoor, desktop, or another scenario supported by the product facts.',
  '- TTM04: visual pain-point solution image. Communicate why the buyer needs it through the scene, such as organized, portable, space-saving, comfortable, protective, or cleaning use, without text, exaggerated before/after effects, or unsupported results.',
  '- TTM05: material and value perception image. Emphasize texture, craftsmanship, structure, capacity, durability, transparency, softness, metal finish, or other real value cues supported by the product information.',
  '- TTM06: device function and multi-scenario combination image. Combine the product core functions with several realistic usage scenarios in one clean multi-zone, split-scene, or cohesive collage-style composition. Do not invent functions, impossible use cases, extra accessories, or misleading results.',
].join('\n')

export function getTikTokSlots(designType: TiktokDesignType) {
  return designType === 'detail' ? TIKTOK_DETAIL_SLOTS : TIKTOK_MAIN_SLOTS
}

function normalizePlan(
  plan: Partial<AmazonImagePlan>,
  index: number,
  slots = ['MAIN', 'PT01', 'PT02', 'PT03', 'PT04', 'PT05', 'PT06'],
): AmazonImagePlan {
  return {
    slot: plan.slot || slots[index] || `PT${String(index).padStart(2, '0')}`,
    label: plan.label || '图片方案',
    ...(plan.kind ? { kind: plan.kind } : {}),
    planMarkdown: plan.planMarkdown || '',
    prompt: plan.prompt || '',
    negativePrompt: plan.negativePrompt || '',
  }
}

function normalizePackageIncludes(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (!Array.isArray(value)) return ''
  return value
    .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
    .map((item) => item.trim())
    .join('\n')
}

function normalizeParsedListing(payload: PlannerApiPayload): ListingParseResult {
  const product = payload.product ?? {}
  const sellingPoints = Array.isArray(payload.sellingPoints)
    ? payload.sellingPoints
        .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
        .slice(0, 5)
    : []

  if (!product.title?.trim()) throw new Error('AI 策划结果缺少商品标题')

  return {
    title: product.title.trim(),
    bullets: sellingPoints,
    inferred: {
      productTitle: product.title.trim(),
      category: product.category?.trim() ?? '',
      ...(product.brand?.trim() ? { brand: product.brand.trim() } : {}),
      color: product.color?.trim() ?? '',
      material: product.material?.trim() ?? '',
      audience: product.audience?.trim() ?? '',
      packageIncludes: normalizePackageIncludes(product.packageIncludes),
      sellingPoints: sellingPoints.join('\n'),
    },
  }
}

function normalizeStyleCandidates(payload: PlannerApiPayload): AmazonStyleCandidate[] {
  const candidates = Array.isArray(payload.styleCandidates) ? payload.styleCandidates : []
  return candidates
    .map((candidate, index) => ({
      label: candidate?.label?.trim() || `风格 ${index + 1}`,
      description: candidate?.description?.trim() || '',
      prompt: candidate?.prompt?.trim() || '',
      negativePrompt: candidate?.negativePrompt?.trim() || '',
    }))
    .filter((candidate) => candidate.prompt)
    .slice(0, 3)
}

function normalizeSeriesStyleGuide(payload: PlannerApiPayload): string {
  return typeof payload.seriesStyleGuide === 'string' ? payload.seriesStyleGuide.trim() : ''
}

export function normalizeListingPlannerApiPayload(
  payload: PlannerApiPayload,
  slots = ['MAIN', 'PT01', 'PT02', 'PT03', 'PT04', 'PT05', 'PT06'],
  marketplaceId?: AmazonMarketplaceId,
): PlannerApiResult {
  const parsed = normalizeParsedListing(payload)
  const seriesStyleGuide = normalizeSeriesStyleGuide(payload)
  const styleCandidates = normalizeStyleCandidates(payload)
  if (!styleCandidates.length) throw new Error('AI 策划结果缺少风格候选方案')

  const rawPlans = Array.isArray(payload.imagePlans) ? payload.imagePlans : []
  const usedIndexes = new Set<number>()
  const isValidCandidate = (candidate: Partial<AmazonImagePlan> | undefined) =>
    Boolean(candidate?.prompt?.trim() && candidate?.planMarkdown?.trim())

  const plans: AmazonImagePlan[] = []
  for (let index = 0; index < slots.length; index++) {
    const expectedSlot = slots[index]!
    const normalizedExpected = expectedSlot.trim().toUpperCase()
    let matchedIndex = rawPlans.findIndex(
      (plan, candidateIndex) =>
        !usedIndexes.has(candidateIndex) &&
        plan?.slot?.trim().toUpperCase() === normalizedExpected &&
        isValidCandidate(plan),
    )
    if (matchedIndex < 0) {
      matchedIndex = rawPlans.findIndex(
        (plan, candidateIndex) => !usedIndexes.has(candidateIndex) && isValidCandidate(plan),
      )
    }
    if (matchedIndex < 0) break
    usedIndexes.add(matchedIndex)
    plans.push(normalizePlan({ ...rawPlans[matchedIndex], slot: expectedSlot }, index, slots))
  }

  if (plans.length !== slots.length) throw new Error(`AI 策划结果不是 ${slots.length} 张图`)

  return {
    mode: 'listing',
    marketplaceId,
    parsed,
    seriesStyleGuide,
    styleCandidates,
    plans,
    aPlusPlans: [],
  }
}
