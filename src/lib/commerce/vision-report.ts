import { createHash } from "node:crypto";
import type { Dossier } from "./compiler";
import type { Production } from "./storyboard";
import { store } from "./store";
import type { TimelineVersion } from "./timeline";

export type VisionAxis = "product" | "action" | "story";
export type VisionFinding = {
  axis: VisionAxis;
  status: "issue" | "unknown" | "recheck" | "clear" | "skip";
  message: string;
  suggestion?: string;
};
export type VisionRow = {
  shotId: string; versionId: string; title: string; start: number; seconds: number;
  measurements?: { productId?: string; productDifference?: number; movement: number; transition?: number };
  direction: string; end?: string; readable: boolean; checks: VisionFinding[];
};
export type VisionReport = {
  id: string; draftId: string; revision: number; fingerprint: string; created: number;
  targetShot?: string; mode: "fixture"; model: "shop-vision-mock-v1"; sku: string; productId?: string;
  facts: string; guardrails: string; rows: VisionRow[];
};

export function fingerprint(draft: Production, clips: TimelineVersion[], dossier: Dossier) {
  return createHash("sha256").update(JSON.stringify([draft.id, draft.revision, draft.accountId, dossier,
    clips.map(clip => [clip.shotId, clip.id])])).digest("hex");
}

export function visionHistory(project: string) {
  const rows = store().prepare("SELECT payload FROM vision_reviews WHERE project=? ORDER BY rowid DESC LIMIT 12")
    .all(project) as { payload: string }[];
  return rows.map(row => JSON.parse(row.payload) as VisionReport);
}

export function matchingReport(draft: Production, clips: TimelineVersion[], dossier: Dossier) {
  const row = store().prepare("SELECT payload FROM vision_reviews WHERE project=? AND fingerprint=? ORDER BY rowid DESC LIMIT 1")
    .get(draft.id, fingerprint(draft, clips, dossier)) as { payload: string } | undefined;
  return row && JSON.parse(row.payload) as VisionReport | undefined;
}
