export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VITEST || process.env.NEXT_PHASE === "phase-production-build") return;
  const { startMediaVideoWorker } = await import("@/lib/commerce/media-video-worker");
  startMediaVideoWorker();
}
