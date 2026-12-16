import { createHash } from "node:crypto";
import type { DirectoryRates } from "./ai-catalog";
import type { TextRate } from "./cost-estimate";

type Entry = {
  capabilities?: unknown;
  inference_metadata?: { request_modality?: unknown; response_modality?: unknown };
  prices?: unknown;
};

export function supportsBailianText(entry: Entry) {
  const metadata = entry.inference_metadata;
  return Array.isArray(entry.capabilities) && entry.capabilities.includes("TG") &&
    [metadata?.request_modality, metadata?.response_modality].every(list =>
      list === undefined || (Array.isArray(list) && list.some(value => /^text$/i.test(String(value)))));
}

// Beijing's directory groups token prices by context length and time band.
// Never substitute cache, media or partial rates for normal chat inference.
export function bailianRate(entry: Entry): TextRate | undefined {
  if (!Array.isArray(entry.prices) || !entry.prices.length) return;
  let input = 0, output = 0;
  for (const group of entry.prices) {
    if (!Array.isArray(group?.prices)) return;
    const bands = new Map<string, Set<string>>();
    for (const row of group.prices) {
      if (row?.type !== "input_token" && row?.type !== "output_token") continue;
      if (!/^每百万\s*tokens?$/i.test(row.price_unit) ||
        (row.currency != null && row.currency !== "CNY") ||
        !/^\d+(\.\d+)?$/.test(String(row.price))) return;
      const amount = Number(row.price);
      if (!(amount > 0 && amount <= 100000)) return;
      if (row.type === "input_token") input = Math.max(input, amount);
      else output = Math.max(output, amount);
      const band = row.time_band ?? "standard";
      if (!bands.has(band)) bands.set(band, new Set());
      bands.get(band)!.add(row.type);
    }
    if (!bands.size || [...bands.values()].some(types => types.size !== 2)) return;
  }
  return { currency: "CNY", input, output, directoryDate: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" }) };
}

// Single local workspace. Retain only validated rates from the last completed
// listing, never a key or rates submitted by the browser. Selected rates are
// persisted in the existing atomic connection save and survive a restart.
let latest: { scope: string; expires: number; rates: DirectoryRates } | undefined;
function scope(dir: string, key: string, workspace: string) {
  return createHash("sha256").update(JSON.stringify([dir, key, workspace])).digest("hex");
}

export function rememberDirectory(dir: string, key: string, workspace: string, rates: DirectoryRates) {
  latest = { scope: scope(dir, key, workspace), expires: Date.now() + 3600000, rates };
}

export function recentRates(dir: string, key: string, workspace: string) {
  return latest && latest.expires > Date.now() && latest.scope === scope(dir, key, workspace)
    ? latest.rates : undefined;
}

export function clearDirectory() { latest = undefined; }
