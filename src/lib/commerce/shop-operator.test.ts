// @vitest-environment node
import { expect, it } from "vitest";
import { projectDashboard, projectPage, type ProjectProgress } from "./project-progress";
import { cutSummary } from "./timeline";

it("separates explicit stills from placeholders and treats older ambiguous sources as unknown", () => {
  expect(cutSummary([{ source: "image", purpose: "still" }, { source: "footage" }, { source: "external" },
    { source: "studio", purpose: "generated" }])).toEqual({
    sample: false, text: "1 镜正式静图 · 1 镜实拍视频 · 1 镜外部视频 · 1 镜模型视频",
  });
  expect(cutSummary([{ source: "image" }, { source: "studio" }])).toEqual({ sample: false, text: "2 镜来源待核对" });
  expect(cutSummary([{ source: "image", purpose: "placeholder" }, { source: "image", purpose: "placeholder" },
    { source: "studio", purpose: "simulation" }])).toEqual({ sample: true, text: "2 镜静帧占位 · 1 镜模拟制作" });
});

const items: ProjectProgress[] = Array.from({ length: 105 }, (_, index) => ({
  id: String(index), title: "同名项目", format: "ugc", accountId: index >= 100 ? "z" : "a",
  skuId: "sku", archived: index === 101, status: "draft", stage: "shots", label: "分镜", action: "继续分镜",
}));
const accounts = [{ id: "a", name: "Z store" }, { id: "z", name: "A store" }];

it("applies account, archive and name sorting across pages before taking a window", () => {
  const page = (query: string) => projectPage(items, new URLSearchParams(query), accounts);
  expect(page("archive=active&sort=account").items[0].accountId).toBe("z");
  expect(page("archive=active&offset=100").items.map(row => row.id)).toEqual(["100", "102", "103", "104"]);
  expect(page("archive=active&account=z&title=同名&status=draft&sku=sku&limit=1")).toMatchObject({ total: 4, items: [{ id: "100" }] });
  expect(page("archive=archived").items.map(row => row.id)).toEqual(["101"]);
});

it("distinguishes a new account, hidden archives and an empty search", () => {
  const archived = items.filter(item => item.archived);
  const page = (query: string) => projectPage(archived, new URLSearchParams(query), accounts);
  expect(page("account=a&archive=active")).toMatchObject({ total: 0, scopeTotal: 0 });
  expect(page("account=z&archive=active")).toMatchObject({ total: 0, scopeTotal: 1 });
  expect(page("account=z&archive=all&title=missing")).toMatchObject({ total: 0, scopeTotal: 1 });
  expect(projectDashboard(archived, [])).toMatchObject({ total: 0, scopeTotal: 1, recent: [] });
});

it("surfaces unresolved tasks even outside the latest page of unarchived projects", () => {
  const projects = items.map(item => item.id === "104" || item.archived
    ? { ...item, taskStatus: "unknown" as const } : item);
  const result = projectDashboard(projects, []);
  expect(result.total).toBe(104);
  expect(result.recent).toHaveLength(5);
  expect(result.tasks.map(item => item.id)).toEqual(["104"]);
});

it("moves a shot across multiple neighbours without swapping, preserving selected clip times", async () => {
  const { moveTimelineShot, previewPosition } = await import("./timeline");
  const clips = [{id:"a", seconds:3}, {id:"b", seconds:5}, {id:"c", seconds:2}];
  const reordered = moveTimelineShot(clips, "a", "c");
  expect(reordered.map(x => x.id)).toEqual(["b","c","a"]);
  expect(reordered[2]).toBe(clips[0]);
  expect(moveTimelineShot(reordered,"a","b")).toEqual(clips);
  expect(moveTimelineShot(clips,"absent","b")).toBe(clips);
  expect(previewPosition([],0)).toBeUndefined();
  expect(previewPosition(reordered,4.5)).toEqual({index:0,start:0,offset:4.5});
  expect(previewPosition(reordered,5)).toEqual({index:1,start:5,offset:0});
  expect(previewPosition(reordered,10)).toEqual({index:2,start:7,offset:3});
});

it("keeps captions local to the playing clip while waiting for the next video source", async () => {
  const { previewCaptions } = await import("./timeline");
  const first = { captions: [{ startSec: 0, endSec: 2, text: "外部字幕" }] };
  const next = { captions: [{ startSec: 0, endSec: 3, text: "模拟字幕" }] };
  expect(previewCaptions(first, 1.99)).toEqual(first.captions);
  expect(previewCaptions(first, 2)).toEqual([]);
  expect(previewCaptions(next, 0)).toEqual(next.captions);
});

it("shows all pending work, preserves archived live tasks and never opens a cancelled legacy job", () => {
  const unresolved = { ...items[101], taskId: "unknown", shotId: "second", taskStatus: "unknown" as const };
  const running = { ...items[1], taskId: "active", shotId: "first", taskStatus: "active" as const };
  const job = { mode: "mock", status: "review", snapshot: { dossier: { name: "杯子", sku: "cup" }, account: { name: "A" } } };
  const jobs = [
    ...[1, 2, 3, 4].map(id => ({ ...job, id: String(id) })),
    { ...job, id: "old", mode: "atlas", status: "failed", actual: 0 },
    { ...job, id: "hidden", archived: true },
    { ...job, id: "render", status: "queued" },
  ] as import("./store").Job[];
  const dashboard = projectDashboard(items, jobs, [running, unresolved]);
  expect(dashboard.tasks.map(item => item.taskId)).toEqual(["unknown", "active"]);
  expect(dashboard.pending).toBe(4);
  expect(dashboard.reviews.map(row => row.id)).toEqual(["1", "2", "3", "4", "render"]);
});
