import type { Account } from "./compiler";
import { costSources } from "./cost-estimate";

// Existing holds and legacy limits use USD cents. Keep the original ledger intact.
export const ledgerFen = (cents: number) => Math.round(cents * costSources.usdCny);
export const maxBudgetFen = ledgerFen(10_000_000);

export function budgetLimits(account: Pick<Account, "cap" | "profile">) {
  return {
    capFen: account.profile?.capFen ?? ledgerFen(account.cap),
    jobCapFen: account.profile?.jobCapFen ?? ledgerFen(account.profile?.jobCap ?? 0),
  };
}

export function availableYuan(account: Pick<Account, "cap" | "profile">, committed: number) {
  return Math.max(0, budgetLimits(account).capFen - ledgerFen(committed)) / 100;
}

// Largest legacy ledger amount whose displayed value fits the new limit.
// Check both sides of the rounding boundary so old limits survive a round trip.
export function ledgerLimit(fen: number) {
  const cents = Math.floor(fen / costSources.usdCny);
  return ledgerFen(cents + 1) <= fen ? cents + 1 : cents;
}

export function modelLedgerCents(amount: number) {
  if (!Number.isFinite(amount) || amount < 0) throw new Error("费用无效");
  return Math.ceil(amount * 100 / costSources.usdCny);
}

export function modelBudget(account: Pick<Account, "cap" | "profile"> & { committed: number }, upper: number) {
  const hold = modelLedgerCents(upper);
  const { capFen, jobCapFen } = budgetLimits(account);
  const overSingle = jobCapFen && (ledgerFen(hold) > jobCapFen || (account.profile?.jobCapFen !== undefined && upper > jobCapFen / 100));
  const overTotal = ledgerFen(account.committed + hold) > capFen ||
    (account.profile?.capFen !== undefined && upper > (capFen - ledgerFen(account.committed)) / 100);
  const error = overSingle ? "本次预估费用超过账号单条任务上限" : overTotal ? "账号剩余预算不足，请先核对费用记录" : "";
  return { hold, error };
}
