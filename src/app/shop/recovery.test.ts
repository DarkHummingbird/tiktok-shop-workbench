import { beforeEach, expect, it } from "vitest";
import { clearRecovery, editorRecoveryKey, newProjectRecoveryKey, readRecovery, writeRecovery } from "./recovery";

beforeEach(() => localStorage.clear());

it("isolates local drafts by workspace, project and revision", () => {
  const first = editorRecoveryKey("workspace-a", "project-1", 3);
  writeRecovery(first, { text: "recovered" });
  expect(readRecovery<{ text: string }>(first)).toEqual({ text: "recovered" });
  expect(readRecovery(editorRecoveryKey("workspace-b", "project-1", 3))).toBeUndefined();
  expect(readRecovery(editorRecoveryKey("workspace-a", "project-1", 4))).toBeUndefined();
  expect(readRecovery(editorRecoveryKey("workspace-a", "project-2", 3))).toBeUndefined();
  clearRecovery(first);
  expect(readRecovery(first)).toBeUndefined();
});

it("keeps new-project recovery separate and rejects malformed storage", () => {
  const key = newProjectRecoveryKey("workspace-a");
  writeRecovery(key, { title: "draft title" });
  expect(readRecovery<{ title: string }>(key)).toEqual({ title: "draft title" });
  localStorage.setItem(key, JSON.stringify({ version: 2, value: { title: "wrong" } }));
  expect(readRecovery(key)).toBeUndefined();
  localStorage.setItem(key, "not-json");
  expect(readRecovery(key)).toBeUndefined();
});
