import { formats, roles, type Asset, type Format } from "@/lib/commerce/compiler";

export type RecoveryEnvelope<T> = { version: 1; updated: number; value: T };

export function editorRecoveryKey(workspaceKey: string, projectId: string, revision: number) {
  return `shop-editor:${workspaceKey}:${projectId}:${revision}`;
}

export function newProjectRecoveryKey(workspaceKey: string, formId = "") {
  // Unqualified keys belong to the single unfinished form saved by older builds.
  return `shop-new-project:${workspaceKey}` + (formId ? ":" + formId : "");
}

export function readRecovery<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<RecoveryEnvelope<T>>;
    return parsed.version === 1 && typeof parsed.updated === "number" ? parsed.value : undefined;
  } catch {
    return;
  }
}

export function writeRecovery<T>(key: string, value: T) {
  try {
    const envelope: RecoveryEnvelope<T> = { version: 1, updated: Date.now(), value };
    localStorage.setItem(key, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

export function clearRecovery(key: string) {
  try { localStorage.removeItem(key); } catch { /* storage is optional */ }
}

export type NewProjectSnapshot = {
  title: string; accountId: string; skuId: string; format: Format; refs: string[];
  cuts?: number[]; uploadRole: Asset["role"]; inputs: Record<string, string>;
};

export function readNewProject(key: string) {
  const item = readRecovery<NewProjectSnapshot>(key);
  if (!item || typeof item.title !== "string" || typeof item.accountId !== "string" || typeof item.skuId !== "string"
    || typeof item.format !== "string" || !Object.hasOwn(formats, item.format)
    || typeof item.uploadRole !== "string" || !Object.hasOwn(roles, item.uploadRole)
    || !Array.isArray(item.refs) || !item.refs.every(id => typeof id === "string")
    || (item.cuts !== undefined && (!Array.isArray(item.cuts) || !item.cuts.every(Number.isFinite)))
    || !item.inputs || typeof item.inputs !== "object" || Array.isArray(item.inputs)
    || !Object.values(item.inputs).every(value => typeof value === "string")) return;
  return item;
}

export function hasFormContent(item: NewProjectSnapshot) {
  return !!(item.title.trim() || item.skuId || item.refs.length || item.cuts?.length ||
    Object.values(item.inputs).some(text => text.trim()));
}

export function pendingForms(workspace: string, account: string) {
  const prefix = newProjectRecoveryKey(workspace);
  const result: { id: string; form: NewProjectSnapshot }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !(key === prefix || key.startsWith(prefix + ":"))) continue;
      const form = readNewProject(key);
      if (form && (!account || account === form.accountId) && hasFormContent(form)) {
        result.push({ id: key.slice(prefix.length + 1), form });
      }
    }
  } catch { /* Browser storage is optional. The editor shows write errors. */ }
  return result;
}

export function tabAccount(workspace: string, accounts: { id: string }[]) {
  try {
    const id = sessionStorage.getItem("shop-scope:" + workspace);
    return accounts.find(account => account.id === id)?.id ?? "";
  } catch { return ""; }
}

export function rememberTabAccount(workspace: string, id: string) {
  try { sessionStorage.setItem("shop-scope:" + workspace, id); } catch { /* optional */ }
}
