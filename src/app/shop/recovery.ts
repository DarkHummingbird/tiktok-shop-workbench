export type RecoveryEnvelope<T> = { version: 1; updated: number; value: T };

export function editorRecoveryKey(workspaceKey: string, projectId: string, revision: number) {
  return `shop-editor:${workspaceKey}:${projectId}:${revision}`;
}

export function newProjectRecoveryKey(workspaceKey: string) {
  return `shop-new-project:${workspaceKey}`;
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
  } catch {
    // Storage can be unavailable in private mode; the server draft remains authoritative.
  }
}

export function clearRecovery(key: string) {
  try { localStorage.removeItem(key); } catch { /* storage is optional */ }
}
