import Database from "better-sqlite3";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, open, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { activeRestore, commerceDir, restoreMarker, restoreRoot, store } from "./store";

const magic = Buffer.from("SHOP-WORKBENCH-1\n");
const maxBytes = 32 * 1024 ** 3;
const database = "workbench.sqlite";
const mediaRoots = ["assets", "videos", "image-drafts", "shots", "studio", "timeline"];
const validPath = /^(?:workbench\.sqlite|(?:assets|videos|image-drafts|shots|studio|timeline)(?:\/[A-Za-z0-9][A-Za-z0-9_.-]{0,119}){1,3})$/;
const validId = /^[a-f0-9-]{36}$/;
const requiredTables = ["accounts", "dossiers", "assets", "jobs", "productions", "product_images", "timeline_versions", "studio_outputs"];

async function* mediaFiles(root: string, relative: string): AsyncGenerator<string> {
  const entries = await readdir(join(root, relative), { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  for (const entry of entries) {
    const name = relative + "/" + entry.name;
    if (!validPath.test(name)) continue;
    if (entry.isDirectory()) yield* mediaFiles(root, name);
    else if (entry.isFile() && /\.(png|jpe?g|webp|gif|bmp|avif|heic|mp4|mov|wav|mp3|m4a|webm)$/i.test(name)
      && !/\.(?:tmp|part)\./i.test(name)) yield name;
  }
}

function entryHeader(name: string, bytes: number) {
  const metadata = Buffer.from(JSON.stringify({ name, bytes }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(metadata.length);
  return Buffer.concat([length, metadata]);
}

export async function backupStream() {
  const staging = await mkdtemp(join(tmpdir(), "shop-backup-"));
  const root = commerceDir();
  try {
    await store().backup(join(staging, database));
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
  async function* archive() {
    try {
      yield magic;
      async function* names() {
        yield database;
        for (const folder of mediaRoots) yield* mediaFiles(root, folder);
      }
      let total = magic.length;
      for await (const name of names()) {
        const path = join(name === database ? staging : root, name);
        const bytes = (await stat(path)).size;
        const header = entryHeader(name, bytes);
        total += bytes + header.length + 32;
        if (total + 4 > maxBytes) throw new Error("备份超过 32 GB");
        yield header;
        const digest = createHash("sha256").update(header.subarray(4));
        for await (const chunk of createReadStream(path)) {
          digest.update(chunk);
          yield chunk;
        }
        yield digest.digest();
      }
      yield Buffer.alloc(4);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }
  const stream = Readable.from(archive());
  stream.once("close", () => void rm(staging, { recursive: true, force: true }).catch(() => {}));
  return Readable.toWeb(stream) as ReadableStream<Uint8Array>;
}

async function validateDatabase(root: string, files: Set<string>) {
  const db = new Database(join(root, database), { readonly: true, fileMustExist: true });
  try {
    db.pragma("trusted_schema = OFF");
    const valid = db.pragma("integrity_check", { simple: true });
    const names = new Set((db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all() as {name: string}[]).map(item => item.name));
    if (valid !== "ok" || requiredTables.some(name => !names.has(name))) throw new Error("备份中的 Shop 数据库不完整");
    if ((db.pragma("foreign_key_check") as unknown[]).length) throw new Error("备份中的数据关联有误");
    const references = db.prepare(`
      SELECT 'assets/' || id || '.' || extension AS path FROM assets
      UNION ALL SELECT 'image-drafts/' || directory || '/' || file FROM product_images
      UNION ALL SELECT 'videos/' || id || '.mp4' FROM jobs WHERE status IN ('review','approved','rejected')
      UNION ALL SELECT 'studio/' || draftId || '/' || step || '-' || token || '.' ||
        CASE step WHEN 'cast' THEN 'png' WHEN 'frame' THEN 'png' WHEN 'voice' THEN 'wav' ELSE 'mp4' END FROM studio_outputs
      UNION ALL SELECT 'timeline/' || draftId || '/' || id || '.mp4' FROM timeline_versions
    `).all() as {path: string}[];
    if (references.some(({path}) => !files.has(path))) throw new Error("备份缺少数据库引用的素材或成片");
  } finally {
    db.close();
  }
}

export async function restoreBackup(body: ReadableStream<Uint8Array>) {
  commerceDir();
  const id = randomUUID();
  await mkdir(restoreRoot(), { recursive: true });
  const staging = await mkdtemp(join(restoreRoot(), ".receiving-"));
  const archive = join(staging, "upload");
  const extracted = join(staging, "data");
  try {
    let total = 0;
    async function* chunks() {
      const reader = body.getReader();
      try {
        while (true) {
          const next = await reader.read();
          if (next.done) return;
          yield next.value;
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    }
    await pipeline(Readable.from(chunks()), new Transform({
      transform(chunk, _encoding, next) {
        total += chunk.length;
        next(total > maxBytes ? new Error("备份超过 32 GB") : null, chunk);
      },
    }), createWriteStream(archive, { flags: "wx" }));
    const input = await open(archive);
    const files = new Set<string>();
    let offset = 0;
    async function read(length: number) {
      if (offset + length > total) throw new Error("备份文件不完整");
      const buffer = Buffer.alloc(length);
      let filled = 0;
      while (filled < length) {
        const { bytesRead } = await input.read(buffer, filled, length - filled, offset + filled);
        if (!bytesRead) throw new Error("备份文件不完整");
        filled += bytesRead;
      }
      offset += length;
      return buffer;
    }
    try {
      if (!(await read(magic.length)).equals(magic)) throw new Error("请选择 Shop 导出的备份文件");
      while (true) {
        const length = (await read(4)).readUInt32BE();
        if (!length) break;
        if (length > 2048 || files.size >= 100000) throw new Error("备份目录无效或超出限制");
        const metadata = await read(length);
        const { name, bytes } = JSON.parse(metadata.toString()) as { name: string; bytes: number };
        if (typeof name !== "string" || !validPath.test(name) || files.has(name) || !Number.isSafeInteger(bytes)
          || bytes < 0 || offset + bytes + 32 > total) throw new Error("备份中的文件记录无效");
        const output = join(extracted, name);
        await mkdir(dirname(output), { recursive: true });
        const digest = createHash("sha256").update(metadata);
        const source = bytes ? createReadStream(archive, { start: offset, end: offset + bytes - 1 }) : Readable.from([]);
        await pipeline(source, new Transform({
          transform(chunk, _encoding, next) { digest.update(chunk); next(null, chunk); },
        }), createWriteStream(output, { flags: "wx" }));
        offset += bytes;
        if (!(await read(32)).equals(digest.digest())) throw new Error("备份文件校验失败");
        files.add(name);
      }
    } finally {
      await input.close();
    }
    if (offset !== total || !files.has(database)) throw new Error("备份内容不完整");
    await validateDatabase(extracted, files);
    await rename(extracted, join(restoreRoot(), id));
    return id;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function selectRestore(id: string) {
  commerceDir();
  if (id && (!validId.test(id) || !(await stat(join(restoreRoot(), id, database))).isFile())) throw new Error("未找到已验证的恢复数据");
  const marker = restoreMarker();
  const temporary = marker + "." + randomUUID();
  try {
    await writeFile(temporary, id, { flag: "wx" });
    await rename(temporary, marker);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function backupStatus() {
  commerceDir();
  const pending = await open(restoreMarker()).then(async file => {
    try { return (await file.readFile("utf8")).trim(); }
    finally { await file.close(); }
  }).catch(error => { if (error.code === "ENOENT") return ""; throw error; });
  const entries = await readdir(restoreRoot(), { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const copies = await Promise.all(entries.filter(entry => entry.isDirectory() && validId.test(entry.name))
    .map(async entry => ({ id: entry.name, created: (await stat(join(restoreRoot(), entry.name))).birthtime.toISOString() })));
  return { active: activeRestore, pending, copies: copies.sort((a, b) => b.created.localeCompare(a.created)) };
}
