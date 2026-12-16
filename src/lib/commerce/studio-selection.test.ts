import { expect, it } from "vitest";
import { studioClip, unselectedStudioClips } from "./timeline";

it("keeps a motion-only result selectable without suggesting it has lip sync audio", () => {
  expect(studioClip({ frame: { token: "image" } })).toBeUndefined();
  expect(studioClip({ motion: { token: "video" } })).toMatchObject({
    source: "studio", studioStep: "motion", studioToken: "video", keepAudio: false,
  });
});

it("uses the same lip sync preview as the studio card, ahead of the silent clip", () => {
  expect(studioClip({ sync: { token: "synced" }, motion: { token: "silent" } })).toMatchObject({
    studioStep: "sync", studioToken: "synced", keepAudio: true,
  });
});

it("takes only completed clips in storyboard order and preserves existing selections", () => {
  const shots = ["picked", "two", "pending", "four"].map(id => ({ id }));
  const clips = unselectedStudioClips(shots, {
    picked: { selected: "existing", versions: [], canRollback: true },
  }, { shots: {
    four: { sync: { token: "four-sync" } },
    pending: { frame: { token: "still" } },
    two: { motion: { token: "two-motion" } },
    picked: { motion: { token: "replacement" } },
  } });
  expect(clips.map(item => [item.shotId, item.studioToken])).toEqual([
    ["two", "two-motion"], ["four", "four-sync"],
  ]);
});
