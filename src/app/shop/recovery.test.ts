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

it("keeps simultaneous forms and the old single form separate, including same-account drafts", async () => {
  const { pendingForms } = await import("./recovery");
  const value = { title: "一个开场", refs: [], skuId: "", inputs: {}, uploadRole: "product", accountId: "a", format: "ugc" };
  writeRecovery(newProjectRecoveryKey("w"), value);
  writeRecovery(newProjectRecoveryKey("w", "second"), value);
  writeRecovery(newProjectRecoveryKey("w", "third"), { ...value, accountId: "b" });
  writeRecovery(newProjectRecoveryKey("other", "second"), value);
  expect(pendingForms("w", "")).toHaveLength(3);
  expect(pendingForms("w", "a").map(row => row.id).sort()).toEqual(["", "second"]);
  expect(pendingForms("w", "b").map(row => row.id)).toEqual(["third"]);
  clearRecovery(newProjectRecoveryKey("w", "second"));
  expect(pendingForms("w", "a").map(row => row.id)).toEqual([""]);
});

it("ignores empty or malformed unfinished forms, including malformed fields in a valid envelope", async () => {
  const { pendingForms } = await import("./recovery");
  const value = { title: " ", refs: [], skuId: "", inputs: {}, uploadRole: "product", accountId: "a", format: "ugc" };
  for (const [id, patch] of Object.entries({ empty: {}, badRefs: { refs: "x" }, badInput: { inputs: { a: {} } },
    badFormat: { format: "constructor", title: "x" }, badCuts: { cuts: ["1"] }, ok: { inputs: { hook: "开场" } } })) {
    writeRecovery(newProjectRecoveryKey("w", id), { ...value, ...patch });
  }
  expect(pendingForms("w", "").map(row => row.id)).toEqual(["ok"]);
});

it("keeps the selected account within its workspace and ignores missing accounts", async () => {
  const { tabAccount, rememberTabAccount } = await import("./recovery");
  const accounts = [{ id: "a" }, { id: "b" }];
  rememberTabAccount("preview", "b");
  expect(tabAccount("preview", accounts)).toBe("b");
  expect(tabAccount("real", accounts)).toBe("");
  expect(tabAccount("preview", accounts.slice(0, 1))).toBe("");
  rememberTabAccount("preview", "");
  expect(tabAccount("preview", accounts)).toBe("");
});
