import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const root = fileURLToPath(new URL("../../", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "shop-skill-eval-"));
const result = join(temp, "result.json");
const processRun = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "evaluation/shop-skills/compare.test.ts"], {
  cwd: root, stdio: "inherit",
  env: { ...process.env, SHOP_LIVE_MEDIA: "0", APP_DATA_DIR: join(temp, "data"), SHOP_SKILL_REPORT: result },
});
if (processRun.status !== 0) throw processRun.error ?? new Error("实验未完成，未写报告");
const data = JSON.parse(readFileSync(result, "utf8"));
const template = readFileSync(new URL("review.html", import.meta.url), "utf8");
const digest = createHash("sha256").update(template).digest("hex").slice(0, 6);
const out = join(root, "evaluation/shop-skills/reports");
mkdirSync(out, { recursive: true });
function save(name, text) {
  const file = join(out, name);
  try {
    writeFileSync(file, text, { flag: "wx" });
  } catch (err) {
    if (err.code !== "EEXIST" || text !== readFileSync(file, "utf8")) throw err;
  }
  console.log(file);
}
save(data.runId + ".json", JSON.stringify(data, null, 2) + "\n");
save(data.runId + "-" + digest + ".html", template.replace("/*RESULT*/null", () => JSON.stringify(data).replaceAll("<", "\\u003c")));
console.table(data.joinSummary);
for (const group of data.screening) console.table(group.totals);
