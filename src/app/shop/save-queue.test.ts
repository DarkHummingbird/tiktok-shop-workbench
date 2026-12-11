import { expect, it } from "vitest";
import { SaveQueue } from "./save-queue";

it("serializes saves and versions each snapshot", async () => {
  const queue = new SaveQueue();
  const events: string[] = [];
  queue.edit();
  const first = queue.run(async version => {
    events.push(`start-${version}`);
    await new Promise(resolve => setTimeout(resolve, 5));
    events.push(`end-${version}`);
    return "first";
  });
  queue.edit();
  const second = queue.run(async version => {
    events.push(`start-${version}`);
    return "second";
  });
  expect(queue.current).toBe(2);
  expect(queue.pending).toBe(2);
  expect(first.version).toBe(1);
  expect(second.version).toBe(2);
  await expect(first.result).resolves.toBe("first");
  await expect(second.result).resolves.toBe("second");
  expect(queue.pending).toBe(0);
  expect(events).toEqual(["start-1", "end-1", "start-2"]);
});

it("continues the queue after a failed save", async () => {
  const queue = new SaveQueue();
  queue.edit();
  const failed = queue.run(async () => { throw new Error("conflict"); });
  await expect(failed.result).rejects.toThrow("conflict");
  queue.edit();
  const next = queue.run(async version => version);
  await expect(next.result).resolves.toBe(2);
});
