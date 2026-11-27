import { describe, expect, it } from 'vitest';
import {
  ROUND_COUNT,
  type BoardOptions,
  addDays,
  buildBoard,
  dateKeyOf,
  daysBetween,
  isValidDateKey,
  parseDateKey,
} from '../src/core/board';
import { EVENTS } from '../src/data/events';
import type { HistoryEvent } from '../src/core/types';

const ev = (id: string, year: number): HistoryEvent => ({
  id,
  year,
  label: id,
  source: 'https://en.wikipedia.org/wiki/X',
});
const many = (count: number): HistoryEvent[] => Array.from({ length: count }, (_, index) => ev(`e${index}`, 1900 + index));

describe('buildBoard', () => {
  it('builds five scored rounds and no anchors by default', () => {
    const board = buildBoard('2026-11-27', EVENTS);
    expect(board.dateKey).toBe('2026-11-27');
    expect(board.rounds).toHaveLength(ROUND_COUNT);
    expect(board.anchors).toHaveLength(1);
    expect(new Set([...board.anchors, ...board.rounds].map((event) => event.id)).size).toBe(ROUND_COUNT + 1);
  });

  it('accepts anchors: 0 — the rounds never build without it', () => {
    const pool = EVENTS.filter((event) => event.id !== 'apollo-11');
    const board = buildBoard('2026-11-27', pool, { anchors: 0, rounds: ROUND_COUNT });
    expect(board.anchors).toEqual([]);
    expect(board.rounds).toHaveLength(ROUND_COUNT);
    for (const round of board.rounds) expect(round.id).not.toBe('apollo-11');
  });

  it('builds a single round with anchors: 0', () => {
    const board = buildBoard('2026-11-27', many(3), { anchors: 0, rounds: 1 });
    expect(board.rounds).toHaveLength(1);
    expect(board.anchors).toHaveLength(0);
  });

  it('never repeats an event between anchors and rounds', () => {
    for (let day = 0; day < 60; day += 1) {
      const key = addDays(new Date('2026-01-01T00:00:00Z'), day).toISOString().slice(0, 10);
      const board = buildBoard(key, EVENTS, { anchors: 2, rounds: 5 });
      const ids = [...board.anchors, ...board.rounds].map((event) => event.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('de-duplicates events supplied twice', () => {
    const board = buildBoard('2026-11-27', many(10), { anchors: 0, rounds: 5 });
    const doubled = buildBoard('2026-11-27', [...many(10), ...many(10)], { anchors: 0, rounds: 5 });
    expect(doubled.rounds.map((event) => event.id)).toEqual(board.rounds.map((event) => event.id));
  });

  it('freezes the board so a round cannot be rewritten mid-game', () => {
    const board = buildBoard('2026-11-27', EVENTS);
    expect(Object.isFrozen(board.rounds)).toBe(true);
    expect(Object.isFrozen(board.anchors)).toBe(true);
  });

  it('rejects a dataset that cannot fill the board', () => {
    expect(() => buildBoard('2026-11-27', many(5), { anchors: 1, rounds: 5 })).toThrow(/Need 6 distinct events/);
    expect(() => buildBoard('2026-11-27', [], { anchors: 0, rounds: 1 })).toThrow(RangeError);
  });

  it.each([{ anchors: -1 }, { anchors: 1.5 }, { anchors: Number.NaN }])('rejects invalid anchor counts: %j', (options: BoardOptions) => {
    expect(() => buildBoard('2026-11-27', many(20), options)).toThrow(RangeError);
  });

  it.each([{ rounds: 0 }, { rounds: -3 }, { rounds: Number.NaN }])('rejects invalid round counts: %j', (options: BoardOptions) => {
    expect(() => buildBoard('2026-11-27', many(20), options)).toThrow(RangeError);
  });

  it('rejects a malformed date key', () => {
    for (const key of ['', '2026-13-01', '2026-02-30', '2026/11/27', 'today', '20261127']) {
      expect(() => buildBoard(key, EVENTS), key).toThrow(RangeError);
    }
  });
});

describe('date keys', () => {
  it('use the UTC calendar day, not the local one', () => {
    expect(dateKeyOf(new Date('2026-11-27T23:59:59.999Z'))).toBe('2026-11-27');
    expect(dateKeyOf(new Date('2026-11-27T00:00:00.000Z'))).toBe('2026-11-27');
    expect(() => dateKeyOf(new Date('nope'))).toThrow(RangeError);
  });

  it('validate real calendar days only', () => {
    expect(isValidDateKey('2024-02-29')).toBe(true);
    expect(isValidDateKey('2023-02-29')).toBe(false);
    expect(isValidDateKey('2026-12-31')).toBe(true);
    expect(isValidDateKey('2026-13-01')).toBe(false);
    expect(isValidDateKey('2026-00-10')).toBe(false);
    expect(isValidDateKey('2026-01-00')).toBe(false);
    expect(isValidDateKey('2026-1-01')).toBe(false);
    expect(parseDateKey('2024-02-29')?.toISOString()).toBe('2024-02-29T00:00:00.000Z');
    expect(parseDateKey('2023-02-29')).toBeNull();
  });

  it('add and subtract whole days across month, year and leap-day boundaries', () => {
    expect(dateKeyOf(addDays(new Date('2024-02-28T00:00:00Z'), 1))).toBe('2024-02-29');
    expect(dateKeyOf(addDays(new Date('2024-02-29T00:00:00Z'), 1))).toBe('2024-03-01');
    expect(dateKeyOf(addDays(new Date('2026-12-31T00:00:00Z'), 1))).toBe('2027-01-01');
    expect(dateKeyOf(addDays(new Date('2026-01-01T00:00:00Z'), -1))).toBe('2025-12-31');
    expect(() => addDays(new Date('2026-01-01T00:00:00Z'), 1.5)).toThrow(TypeError);
  });

  it('count whole days between keys either way round', () => {
    expect(daysBetween('2024-01-01', '2024-03-01')).toBe(60);
    expect(daysBetween('2024-03-01', '2024-01-01')).toBe(-60);
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(daysBetween('2024-01-01', '2024-01-01')).toBe(0);
    expect(() => daysBetween('2024-01-01', 'soon')).toThrow(RangeError);
  });
});
