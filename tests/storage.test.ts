import { describe, expect, it, vi } from 'vitest';
import {
  DAILY_HISTORY_LIMIT,
  MAX_NAME_LENGTH,
  STORAGE_KEY,
  cleanName,
  clearState,
  emptyState,
  loadState,
  memoryStorage,
  pruneDaily,
  sanitiseState,
  saveState,
  type PersistedState,
  type StorageLike,
} from '../src/core/storage';
import { ALLOWED_STORAGE_KEYS, STORAGE_PREFIX, isOwnedKey } from '../src/core/site';
import { safeStorage } from '../src/ui/deps';

const fullState = (): PersistedState => ({
  version: 1,
  name: 'Ada',
  streak: 4,
  bestStreak: 9,
  lastPlayed: '2026-11-26',
  bestScore: 42,
  daily: { '2026-11-26': 42, '2026-11-25': 900 },
});

describe('storage surface', () => {
  it('writes one key, which is the only key it is allowed to own', () => {
    const storage = memoryStorage();
    expect(saveState(storage, fullState())).toBe(true);
    expect(storage.getItem(STORAGE_KEY)).toBe(JSON.stringify(fullState()));
    expect(ALLOWED_STORAGE_KEYS).toEqual([STORAGE_KEY]);
    expect(STORAGE_KEY.startsWith(STORAGE_PREFIX)).toBe(true);
    expect(isOwnedKey(STORAGE_KEY)).toBe(true);
    expect(isOwnedKey('_ga')).toBe(false);
    expect(isOwnedKey('cookie')).toBe(false);
  });

  it('round-trips a full state', () => {
    const storage = memoryStorage();
    saveState(storage, fullState());
    expect(loadState(storage)).toEqual(fullState());
  });

  it('starts empty and never throws on a missing or broken file', () => {
    const storage = memoryStorage();
    expect(loadState(storage)).toEqual(emptyState());
    storage.setItem(STORAGE_KEY, '{not json');
    expect(loadState(storage)).toEqual(emptyState());
    storage.setItem(STORAGE_KEY, 'null');
    expect(loadState(storage)).toEqual(emptyState());
    storage.setItem(STORAGE_KEY, '[]');
    expect(loadState(storage)).toEqual(emptyState());
  });

  it('reports a refused write instead of throwing', () => {
    const broken: StorageLike = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(saveState(broken, fullState())).toBe(false);
    expect(loadState(broken)).toEqual(emptyState());
    expect(() => clearState(broken)).not.toThrow();
  });

  it('clears only its own key', () => {
    const storage = memoryStorage();
    saveState(storage, fullState());
    storage.setItem('someone-else', 'x');
    clearState(storage);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    expect(storage.getItem('someone-else')).toBe('x');
  });

  it('falls back to memory when localStorage is blocked', () => {
    const blocked = {
      getItem: () => null,
      setItem: () => { throw new Error('private mode'); },
      removeItem: () => undefined,
    } as unknown as Storage;
    const fallback = safeStorage(blocked);
    expect(saveState(fallback, fullState())).toBe(true);
    expect(loadState(fallback).name).toBe('Ada');
  });
});

describe('sanitiseState', () => {
  it('keeps only the fields it understands', () => {
    const state = sanitiseState({ ...fullState(), extra: 'drop me', evil: { nested: true } });
    expect(state).toEqual(fullState());
    expect('extra' in state).toBe(false);
  });

  it('drops an unknown version or a non-object', () => {
    expect(sanitiseState({ ...fullState(), version: 2 })).toEqual(emptyState());
    expect(sanitiseState({ ...fullState(), version: '1' })).toEqual(emptyState());
    expect(sanitiseState('2026-11-27')).toEqual(emptyState());
    expect(sanitiseState(undefined)).toEqual(emptyState());
  });

  it('cleans a hostile name', () => {
    const state = sanitiseState({ ...fullState(), name: '  <script>alert(1)</script>   x  ' });
    expect(state.name).toBe('<script>alert(1)</');
    expect(state.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
  });

  it('repairs numbers and dates that cannot be trusted', () => {
    const state = sanitiseState({
      version: 1,
      name: 7,
      streak: -3,
      bestStreak: 2.5,
      lastPlayed: 'yesterday',
      bestScore: -1,
      daily: { '2026-11-26': 12, 'not-a-day': 5, '2026-11-25': -4, '2026-11-24': 1.5, '2026-11-23': 'x' },
    });
    expect(state).toMatchObject({ name: '', streak: 0, bestStreak: 0, lastPlayed: null, bestScore: null });
    expect(state.daily).toEqual({ '2026-11-26': 12 });
  });

  it('never lets the best streak trail the current one', () => {
    expect(sanitiseState({ ...fullState(), streak: 12, bestStreak: 3 }).bestStreak).toBe(12);
  });
});

describe('pruneDaily', () => {
  it('keeps the newest days up to the limit and drops the rest', () => {
    const daily: Record<string, number> = {};
    for (let day = 1; day <= DAILY_HISTORY_LIMIT + 10; day += 1) {
      daily[`2026-${String(Math.floor(day / 28) + 1).padStart(2, '0')}-${String((day % 28) + 1).padStart(2, '0')}`] = day;
    }
    daily['2027-01-01'] = 99;
    const pruned = pruneDaily(daily);
    expect(Object.keys(pruned)).toHaveLength(DAILY_HISTORY_LIMIT);
    expect(pruned['2027-01-01']).toBe(99);
    expect(Object.keys(pruned)[0]).toBe('2027-01-01');
  });

  it('leaves a small history untouched', () => {
    expect(pruneDaily({ '2026-11-26': 1 })).toEqual({ '2026-11-26': 1 });
    expect(pruneDaily({})).toEqual({});
  });
});

describe('cleanName', () => {
  it('trims, collapses whitespace and caps the length', () => {
    expect(cleanName('  Ada   Lovelace  ')).toBe('Ada Lovelace');
    expect(cleanName('a\nb\tc')).toBe('a b c');
    expect(cleanName('x'.repeat(50))).toHaveLength(MAX_NAME_LENGTH);
    expect(cleanName('')).toBe('');
  });

  it('stores a name as text, never as markup', () => {
    expect(cleanName('<b>hi</b>')).toBe('<b>hi</b>');
  });
});

describe('memoryStorage', () => {
  it('behaves like storage without touching the real one', () => {
    const storage = memoryStorage();
    const spy = vi.spyOn(Storage.prototype, 'setItem');
    storage.setItem('a', '1');
    expect(storage.getItem('a')).toBe('1');
    storage.removeItem('a');
    expect(storage.getItem('a')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});
