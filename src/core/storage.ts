/**
 * Everything the game remembers about a player lives here and nowhere else:
 * localStorage, on this device. Nothing is ever transmitted.
 */

export interface PersistedState {
  readonly version: 1;
  readonly name: string;
  readonly streak: number;
  readonly bestStreak: number;
  readonly lastPlayed: string | null;
  readonly bestScore: number | null;
  /** dateKey -> best score for that day. Pruned to the last year of plays. */
  readonly daily: Readonly<Record<string, number>>;
}

export const STORAGE_KEY = 'way-back/state/v1';
export const MAX_NAME_LENGTH = 18;
/** How many days of daily scores are kept; older entries are dropped. */
export const DAILY_HISTORY_LIMIT = 60;

export function emptyState(): PersistedState {
  return { version: 1, name: '', streak: 0, bestStreak: 0, lastPlayed: null, bestScore: null, daily: {} };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A storage that silently does nothing, for private mode or blocked storage. */
export function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keep only what we understand; a corrupted or older file must never crash the app. */
export function sanitiseState(raw: unknown): PersistedState {
  const base = emptyState();
  if (!isPlainObject(raw) || raw.version !== 1) return base;
  const name = typeof raw.name === 'string' ? cleanName(raw.name) : '';
  const streak = positiveInt(raw.streak);
  const bestStreak = positiveInt(raw.bestStreak);
  const lastPlayed = typeof raw.lastPlayed === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastPlayed) ? raw.lastPlayed : null;
  const bestScore = nonNegativeInt(raw.bestScore);
  const daily: Record<string, number> = {};
  if (isPlainObject(raw.daily)) {
    for (const [key, value] of Object.entries(raw.daily)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(key) && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
        daily[key] = value;
      }
    }
  }
  return { version: 1, name, streak, bestStreak: Math.max(bestStreak, streak), lastPlayed, bestScore, daily: pruneDaily(daily) };
}

function positiveInt(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function nonNegativeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** Newest-first by date key; keeps the most recent DAILY_HISTORY_LIMIT days. */
export function pruneDaily(daily: Readonly<Record<string, number>>): Record<string, number> {
  const keys = Object.keys(daily).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  const kept: Record<string, number> = {};
  for (const key of keys.slice(0, DAILY_HISTORY_LIMIT)) {
    const value = daily[key];
    if (value !== undefined) kept[key] = value;
  }
  return kept;
}

export function loadState(storage: StorageLike): PersistedState {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    return sanitiseState(JSON.parse(raw) as unknown);
  } catch {
    return emptyState();
  }
}

/** Returns false when the write was refused (private mode, quota, blocked). */
export function saveState(storage: StorageLike, state: PersistedState): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearState(storage: StorageLike): void {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    /* nothing to do */
  }
}

/** Trim, collapse whitespace and cap length. */
export function cleanName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
}
