import { expect, it } from "vitest";
import { destinations, destinationPath, firstVideoStep, readDestination, readVideoEntry, videoEntryPath } from "./shop-navigation";

it("round-trips the sidebar destinations without leaving Shop", () => {
  for (const page of Object.keys(destinations)) {
    const url = new URL(destinationPath(page), "http://localhost");
    expect(url.pathname).toBe("/shop");
    expect(readDestination(url.searchParams.get("view"))).toBe(page);
  }
  expect(destinationPath("start-video")).toBe("/shop?view=start-video");
  expect(destinationPath("assistant")).toBe("/shop?view=assistant");
});

it("pins only the requested job and ignores invalid destinations", () => {
  expect(destinationPath("jobs", "id&project=other")).toBe("/shop?view=jobs&job=id%26project%3Dother");
  expect(destinationPath("operations", "job-1")).toBe("/shop?view=operations&job=job-1");
  expect(destinationPath("api-connections", "old")).toBe("/shop?view=api-connections");
  expect(destinationPath("constructor")).toBe("/shop");
  expect(readDestination("/start")).toBe("home");
});

it("shows the next creation step for the selected account and shared catalogue", () => {
  const owners = [{ id: "tea", category: "food" }, { id: "desk", category: "general" }] as const;
  const products = [{ category: "general" as const }];
  expect(firstVideoStep([], [], "")).toBe("account");
  expect(firstVideoStep([...owners], [], "")).toBe("product");
  expect(firstVideoStep([...owners], products, "")).toBe("video");
  expect(firstVideoStep([...owners], products, "tea")).toBe("product");
  expect(firstVideoStep([...owners], products, "desk")).toBe("video");
});

const workspace = {
  workspaceKey: "local",
  dossiers: [{ id: "box" }],
  assets: [
    { id: "front", skuId: "box", role: "product" as const },
    { id: "desk", skuId: "box", role: "scene" as const },
    { id: "other", skuId: "drink", role: "product" as const },
    { id: "audio", skuId: "box", role: "voiceover" as const },
  ],
};
const params = (path: string) => new URL(path, "http://localhost").searchParams;

it("restores product and image order before starting and after sending an assistant message", () => {
  const seed = { skuId: "box", refs: ["front", "desk"] };
  expect(readVideoEntry(params(videoEntryPath("start-video", "local", seed)), workspace)).toEqual({ seed });
  expect(readVideoEntry(params(videoEntryPath("assistant", "local", seed, "chat")), workspace))
    .toEqual({ seed, session: "chat" });
  expect(readVideoEntry(params(videoEntryPath("assistant", "local")), workspace)).toEqual({});
});

it("does not substitute other images or sessions when the original reference cannot be restored", () => {
  for (const refs of [["gone"], ["other"], ["audio"], ["front", "front"]]) {
    const query = params(videoEntryPath("assistant", "local", { skuId: "box", refs }, "chat"));
    expect(readVideoEntry(query, workspace)).toEqual({ invalid: true });
  }
  expect(readVideoEntry(params(videoEntryPath("assistant", "another", undefined, "chat")), workspace)).toEqual({ invalid: true });
  expect(readVideoEntry(params(videoEntryPath("start-video", "local", { skuId: "deleted", refs: [] })), workspace)).toEqual({ invalid: true });
});
