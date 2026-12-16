import { aggregateByStyle } from "@/lib/performance-insights";
import type { Format } from "./compiler";

export const metricColumns = ["jobId", "views", "clicks", "orders", "gmvUsd", "completionPercent"] as const;
export const optionalMetricColumns = ["retention3s", "refundUsd", "adSpendUsd", "profitUsd"] as const;
export type Metric = { jobId: string; views: number; clicks: number; orders: number; gmvUsd: number; completionPercent: number; retention3s?: number; refundUsd?: number; adSpendUsd?: number; profitUsd?: number };
export type LinkedMetric = Metric & { accountId: string; skuId?: string; sku: string; format: Format; title: string; creativeCode?: string; hook?: string; costUsd?: number };

export function metricOf(row: Record<string, unknown>): Metric {
  if (typeof row.jobId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(row.jobId)) throw new Error("任务编号无效");
  const value = (key: typeof metricColumns[number], max: number, whole = false) => {
    const raw = row[key];
    if (typeof raw !== "number" && (typeof raw !== "string" || !/^\d+(?:\.\d+)?$/.test(raw.trim()))) throw new Error(`${key} 须为数字`);
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > max || (whole && !Number.isSafeInteger(n))) throw new Error(`${key} 数值超出范围`);
    return n;
  };
  const optional: Partial<Metric> = {};
  for (const key of optionalMetricColumns) {
    const raw = row[key];
    if (raw === undefined || raw === "") continue;
    if (typeof raw !== "number" && (typeof raw !== "string" || !/^-?\d+(?:\.\d+)?$/.test(raw.trim()))) throw new Error(`${key} 须为数字`);
    const n = Number(raw);
    if (!Number.isFinite(n) || n < (key === "profitUsd" ? -1e12 : 0) || n > (key === "retention3s" ? 100 : 1e12)) throw new Error(`${key} 数值超出范围`);
    optional[key] = n;
  }
  return { ...optional, jobId: row.jobId, views: value("views", 1e12, true), clicks: value("clicks", 1e12, true),
    orders: value("orders", 1e12, true), gmvUsd: value("gmvUsd", 1e12), completionPercent: value("completionPercent", 100) };
}

export function parseMetricsCsv(csv: string) {
  const [header = "", ...lines] = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const cells = (line: string) => line.split(",").map(part => part.trim().replace(/^"([^"]*)"$/, "$1"));
  const keys = cells(header);
  if (new Set(keys).size !== keys.length || !metricColumns.every(column => keys.includes(column)) ||
      keys.some(key => ![...metricColumns, ...optionalMetricColumns].some(column => column === key))) {
    throw new Error(`CSV 表头须包含 ${metricColumns.join(", ")}`);
  }
  if (!lines.length || lines.length > 1000) throw new Error("CSV 需要 1–1000 行数据");
  const ids = new Set<string>();
  return lines.map((line, index) => {
    const values = cells(line);
    try {
      if (values.length !== keys.length) throw new Error("列数错误");
      const metric = metricOf(Object.fromEntries(keys.map((key, i) => [key, values[i]])));
      if (ids.has(metric.jobId)) throw new Error("同一成片只能出现一次");
      ids.add(metric.jobId);
      return metric;
    } catch (error) {
      throw new Error(`第 ${index + 2} 行：${error instanceof Error ? error.message : "数据无效"}`);
    }
  });
}

export function rankFormats(records: LinkedMetric[]) {
  return aggregateByStyle(records.map(item => ({ style: item.format, views: item.views, orders: item.orders })))
    .map(item => ({ ...item, format: item.style as Format }));
}

export function campaignSuggestions(records: LinkedMetric[], budget: number) {
  const eligible = rankFormats(records).filter(row => row.samples >= 2 && row.conversionRate > 0);
  const total = eligible.reduce((sum, row) => sum + row.conversionRate, 0);
  let assigned = 0;
  return eligible.map((row, index) => {
    const remaining = Math.max(0, budget - assigned);
    const dollars = index === eligible.length - 1 ? remaining : Math.floor(budget * row.conversionRate / total * 100) / 100;
    assigned += dollars;
    const sample = records.filter(record => record.format === row.format && record.views > 0 && record.orders > 0)
      .sort((a,b) => b.orders / b.views - a.orders / a.views || b.views - a.views)[0];
    return { ...row, budget: dollars, sample };
  });
}

const topics = [
  { name: "尺寸与适配", pattern: /尺码|尺寸|太[大长小短]|size|\bfit\b|small|large/i, hook: "用尺码表或实物对比演示适配条件" },
  { name: "质量与耐用疑问", pattern: /质量|坏|破|耐用|quality|durab|broke|flimsy/i, hook: "拍材质与结构特写，展示实测范围" },
  { name: "使用与安装", pattern: /安装|难用|好用|怎么用|setup|install|easy to use|hard to use/i, hook: "用三步演示说明使用方法" },
  { name: "口味与配料", pattern: /味道|口味|配料|过敏|taste|flavou?r|allerg|ingredient/i, hook: "展示真实包装标注、实物和食用场景" },
  { name: "物流与包装", pattern: /包装|物流|快递|运输|packag|delivery|shipping/i, hook: "拍真实开箱及包装清单" },
];
export function analyzeComments(source: string) {
  const lines = [...new Set(source.split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
  return { count: lines.length, topics: topics.map(({ name, pattern, hook }) => {
    const matches = lines.filter(line => pattern.test(line));
    return { name, hook, count: matches.length, examples: matches.slice(0, 3) };
  }).filter(item => item.count).sort((a, b) => b.count - a.count) };
}
