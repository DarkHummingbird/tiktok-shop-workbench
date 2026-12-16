import { execFile } from "node:child_process";
import { statfs } from "node:fs/promises";
import { promisify } from "node:util";
import { ffmpegBin, ffprobeBin } from "@/lib/ffmpeg-path";
import { commerceDir, store } from "./store";

const execute = promisify(execFile);
export type Diagnostic = { name: string; status: "ok" | "warning" | "error"; detail: string };

export async function shopDiagnostics(): Promise<Diagnostic[]> {
  const checks: Diagnostic[] = [];
  const quick = store().prepare("PRAGMA quick_check").get() as { quick_check?: string };
  checks.push({ name: "SQLite 数据库", status: quick.quick_check === "ok" ? "ok" : "error", detail: quick.quick_check ?? "无法检查" });
  for (const [name, binary] of [["FFmpeg", ffmpegBin()], ["FFprobe", ffprobeBin()]] as const) {
    try {
      const { stdout } = await execute(binary, ["-version"], { timeout: 5000, maxBuffer: 1024 * 1024 });
      checks.push({ name, status: "ok", detail: stdout.split("\n")[0].slice(0, 180) });
    } catch {
      checks.push({ name, status: "error", detail: "无法执行，请检查安装路径和执行权限" });
    }
  }
  try {
    const fs = await statfs(commerceDir());
    const free = Number(fs.bavail) * Number(fs.bsize);
    checks.push({ name: "可用磁盘空间", status: free < 1024 ** 3 ? "warning" : "ok", detail: `${(free / 1024 ** 3).toFixed(1)} GB` });
  } catch {
    checks.push({ name: "可用磁盘空间", status: "warning", detail: "无法读取" });
  }
  const pending = store().prepare("SELECT COUNT(*) AS count FROM media_video_tasks").get() as { count: number };
  checks.push({ name: "媒体任务记录", status: "ok", detail: `${pending.count} 条；后台只恢复查询，不自动提交生成` });
  return checks;
}
