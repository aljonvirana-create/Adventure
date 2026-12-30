/**
 * Safe, strictly typed localStorage helpers so private browsing or quota-full
 * conditions never crash boot or silently lose saves without telling the player.
 */

export type StorageWarningKind = 'read' | 'write' | 'remove' | 'quota';
export type StorageWarningHandler = (kind: StorageWarningKind, message: string, key: string) => void;

const warnedKinds = new Set<StorageWarningKind>();
let warningHandler: StorageWarningHandler | null = null;

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

function reportWarning(kind: StorageWarningKind, key: string, err: unknown): void {
  const effectiveKind: StorageWarningKind = kind === 'write' && isQuotaError(err) ? 'quota' : kind;
  if (warnedKinds.has(effectiveKind)) return;
  warnedKinds.add(effectiveKind);
  const message =
    effectiveKind === 'quota'
      ? 'Browser storage is full — export your save or clear space so progress is kept.'
      : 'Browser storage is blocked (private mode?) — progress will only last this session.';
  if (warningHandler) {
    warningHandler(effectiveKind, message, key);
  }
}

export function setStorageWarningHandler(handler: StorageWarningHandler | null): void {
  warningHandler = handler;
}

export function resetStorageWarnings(): void {
  warnedKinds.clear();
}

export function getStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) return null;
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function safeGetItem(key: string): string | null {
  const storage = getStorage();
  if (!storage) {
    reportWarning('read', key, null);
    return null;
  }
  try {
    return storage.getItem(key);
  } catch (err) {
    reportWarning('read', key, err);
    return null;
  }
}

export function safeSetItem(key: string, value: string): boolean {
  const storage = getStorage();
  if (!storage) {
    reportWarning('write', key, null);
    return false;
  }
  try {
    storage.setItem(key, value);
    return true;
  } catch (err) {
    reportWarning('write', key, err);
    return false;
  }
}

export function safeRemoveItem(key: string): boolean {
  const storage = getStorage();
  if (!storage) {
    reportWarning('remove', key, null);
    return false;
  }
  try {
    storage.removeItem(key);
    return true;
  } catch (err) {
    reportWarning('remove', key, err);
    return false;
  }
}

export function safeReadJson<T>(key: string, fallback: T): T {
  const raw = safeGetItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeWriteJson(key: string, value: unknown): boolean {
  try {
    return safeSetItem(key, JSON.stringify(value));
  } catch (err) {
    reportWarning('write', key, err);
    return false;
  }
}

export function saveKeyFor(name: string): string {
  const key = String(name || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_-]/g, '');
  return `wildbound_save_${key || 'survivor'}`;
}
