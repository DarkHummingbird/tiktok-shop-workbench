import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { backupStatus, backupStream, restoreBackup, selectRestore } from "./backup";
import { commerceDir, restoreRoot, store } from "./store";

it("round-trips SQLite and asset bytes without replacing the active data, and rejects a corrupt backup", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "shop-backup-test-"));
  vi.stubEnv("APP_DATA_DIR", temporary);
  try {
    const db = store();
    db.prepare("INSERT INTO assets VALUES(?, ?, ?, ?, ?, ?)").run("sample", "测试图", "product", null, "png", "image/png");
    await mkdir(join(commerceDir(), "assets"));
    const image = Buffer.from([1, 22, 245, 17]);
    await writeFile(join(commerceDir(), "assets", "sample.png"), image);
    const exported = Buffer.from(await new Response(await backupStream()).arrayBuffer());
    const body = (bytes: Buffer) => new Response(new Uint8Array(bytes)).body!;
    const id = await restoreBackup(body(exported));
    expect(await readFile(join(restoreRoot(), id, "assets", "sample.png"))).toEqual(image);
    await selectRestore(id);
    expect(await backupStatus()).toMatchObject({ active: "", pending: id });
    expect(commerceDir()).toBe(join(temporary, "shop-workbench"));

    const corrupt = Buffer.from(exported);
    corrupt[corrupt.length - 10] ^= 1;
    await expect(restoreBackup(body(corrupt))).rejects.toThrow("校验失败");
    expect((await backupStatus()).copies).toHaveLength(1);

    await rm(join(commerceDir(), "assets", "sample.png"));
    const incomplete = Buffer.from(await new Response(await backupStream()).arrayBuffer());
    await expect(restoreBackup(body(incomplete))).rejects.toThrow("缺少数据库引用");
  } finally {
    store().close();
    vi.unstubAllEnvs();
    await rm(temporary, { recursive: true, force: true });
  }
});
