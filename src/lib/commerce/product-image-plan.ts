import { getTikTokSlots, normalizeListingPlannerApiPayload, TIKTOK_MAIN_SLOT_GUIDE } from "@/lib/vendor/image-studio/listing-plans";
import type { Dossier } from "./compiler";

export function mockProductImagePlan(dossier: Dossier) {
  const slots = [...getTikTokSlots("main")];
  const labels = ["白底主图", "商品英雄图", "生活使用图", "痛点解法图", "材质与细节图", "多场景功能图"];
  const guide = TIKTOK_MAIN_SLOT_GUIDE.split("\n").slice(1);
  return normalizeListingPlannerApiPayload({
    product: { title: dossier.name, category: dossier.category, audience: dossier.audience },
    sellingPoints: dossier.evidence && dossier.claims ? [dossier.claims] : [],
    seriesStyleGuide: "Keep the actual packaging and product proportions consistent across the image set.",
    styleCandidates: [
      { label: "简洁中性", description: "干净底色", prompt: "Neutral commercial photography." },
      { label: "暖色桌面", description: "柔和暖光", prompt: "Warm editorial product lighting." },
      { label: "冷色陈列", description: "冷色棚拍", prompt: "Cool clean product display." },
    ],
    imagePlans: slots.map((slot, index) => ({
      slot, label: labels[index], planMarkdown: guide[index],
      prompt: `${guide[index]} Product: ${dossier.name}. Verified details: ${dossier.facts}.`,
      negativePrompt: "Do not add unsupported claims, styling marks or accessories.",
    })),
  }, slots);
}
