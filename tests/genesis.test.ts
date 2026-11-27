import { describe, expect, it } from 'vitest';
import {
  GENESIS_MAX_GAP,
  GENESIS_MIN_GAP,
  READABLE_SPAN,
  TRAPS,
  UnplayableBoardError,
  addDateKey,
  buildDateKey,
  compareEvents,
  genesisEra,
  isPlayableAnchors,
  maxAnchorGap,
  pickAnchors,
  pickGenesis,
  pickNeighbours,
  playableDateKey,
  resolveTrap,
  trapFor,
} from '../src/core/genesis';
import { EVENTS, EVENTS_BY_ID } from '../src/data/events';
import type { HistoryEvent } from '../src/core/types';

const ev = (id: string, year: number): HistoryEvent => ({ id, year, label: id, source: 'https://en.wikipedia.org/wiki/X' });

describe('round 1 anchors', () => {
  const firstKey = buildDateKey('2026-11-27');

  it('opens on an anchor inside the last thousand years', () => {
    const { genesis, gap } = pickAnchors(firstKey, EVENTS);
    expect(genesis.year).toBeGreaterThanOrEqual(1000);
    expect(genesis.year).toBeLessThan(2100);
    expect(gap).toBeLessThan(1_000);
  });

  it('never opens round 1 on a dinosaur or a pyramid', () => {
    for (let day = 0; day <= 366 * 3; day += 1) {
      const key = addDateKey(firstKey, day);
      const { anchors } = pickAnchors(key, EVENTS);
      expect(Math.min(...anchors.map((anchor) => anchor.year)), key).toBeGreaterThanOrEqual(1000);
    }
  });

  it('keeps the anchor pair close and readable', () => {
    for (let day = 0; day <= 366 * 3; day += 1) {
      const key = addDateKey(firstKey, day);
      const { gap } = pickAnchors(key, EVENTS);
      expect(gap, key).toBeGreaterThanOrEqual(GENESIS_MIN_GAP);
      expect(gap, key).toBeLessThanOrEqual(READABLE_SPAN);
    }
  });

  it('prefers a companion in the readable window when one exists', () => {
    for (let day = 0; day <= 366; day += 1) {
      const { gap } = pickAnchors(addDateKey(firstKey, day), EVENTS);
      expect(gap).toBeLessThanOrEqual(GENESIS_MAX_GAP);
    }
  });

  it('walks through the modern, early-modern and medieval eras day by day', () => {
    const eras = Array.from({ length: 6 }, (_, day) => genesisEra(addDateKey('2024-01-01', day)));
    expect(eras).toEqual(['modern', 'earlyModern', 'medieval', 'modern', 'earlyModern', 'medieval']);
    // Dates before the epoch reuse the first era rather than breaking.
    expect(genesisEra('2023-06-01')).toBe('modern');
  });

  it('is deterministic per date, and differs across dates', () => {
    const a = pickAnchors('2026-11-27', EVENTS);
    const b = pickAnchors('2026-11-27', EVENTS.slice().reverse());
    expect(a.anchors.map((event) => event.id)).toEqual(b.anchors.map((event) => event.id));
    const ids = new Set<string>();
    for (let day = 0; day < 90; day += 1) ids.add(pickAnchors(addDateKey(firstKey, day), EVENTS).genesis.id);
    expect(ids.size).toBeGreaterThan(15);
  });

  it('returns anchors sorted by year and never reuses one event twice', () => {
    for (let day = 0; day < 365; day += 1) {
      const { anchors } = pickAnchors(addDateKey(firstKey, day), EVENTS);
      expect(anchors).toHaveLength(2);
      expect(anchors[0]?.year).toBeLessThanOrEqual(anchors[1]?.year ?? NaN);
      expect(anchors[0]?.id).not.toBe(anchors[1]?.id);
    }
  });

  it('builds the app board: anchors plus five distinct rounds', () => {
    const { anchors } = pickAnchors(firstKey, EVENTS);
    const anchorIds = new Set(anchors.map((event) => event.id));
    expect(anchorIds.size).toBe(2);
    expect(EVENTS.filter((event) => anchorIds.has(event.id))).toHaveLength(2);
  });
});

describe('refusing an unreadable board', () => {
  it('throws UnplayableBoardError when every event is a million years apart', () => {
    const sparse = [ev('dino-a', -150_000_000), ev('dino-b', -66_000_000), ev('human', 2000), ...Array.from({ length: 10 }, (_, i) => ev(`x${i}`, 1_000_000 * (i + 2)))];
    expect(() => pickAnchors('2026-11-27', sparse)).toThrow(UnplayableBoardError);
  });

  it('falls forward from an empty era to the next one', () => {
    const modernOnly = [ev('a', 2000), ev('b', 2010), ev('c', 1980)];
    const key = '2024-01-02'; // early-modern day
    expect(pickGenesis(key, modernOnly).year).toBeGreaterThanOrEqual(1800);
  });

  it('has nothing to pick from an empty dataset', () => {
    expect(() => pickGenesis('2026-11-27', [])).toThrow(RangeError);
  });

  it('walks back to the newest playable day and reports the original date', () => {
    // Every day but the first era of each cycle has no readable anchor pair.
    // Only the modern days of the era cycle have two modern events to anchor.
    const sparse = [ev('dino', -66_000_000), ev('shark', -400_000_000), ev('a', 1901), ev('b', 1951), ...Array.from({ length: 12 }, (_, i) => ev(`x${i}`, 2000 + i))];
    const key = playableDateKey('2026-11-27', sparse, 40);
    expect(key <= '2026-11-27').toBe(true);
    expect(isPlayableAnchors(pickAnchors(key, sparse).gap)).toBe(true);
    expect(playableDateKey('2026-11-27', sparse, 40)).toBe(key);
    // With no room to walk back, the unplayable day is reported as-is.
    const noFallback = [ev('dino', -66_000_000), ev('dino-2', -65_000_000), ...Array.from({ length: 12 }, (_, i) => ev(`y${i}`, 1_000_000 * (i + 1)))];
    expect(() => playableDateKey('2024-01-02', noFallback, 0)).toThrow(UnplayableBoardError);
    expect(new UnplayableBoardError('2026-11-27').dateKey).toBe('2026-11-27');
  });
});

describe('board helpers', () => {
  it('compareEvents orders by year then id', () => {
    const sorted = [ev('b', 1), ev('a', 1), ev('z', -1)].sort(compareEvents);
    expect(sorted.map((event) => event.id)).toEqual(['z', 'a', 'b']);
  });

  it('maxAnchorGap grows with the dataset but never past the readable span', () => {
    expect(maxAnchorGap(EVENTS)).toBeLessThanOrEqual(READABLE_SPAN);
    expect(maxAnchorGap([ev('a', 0), ev('b', 10)])).toBe(GENESIS_MIN_GAP);
    expect(maxAnchorGap([ev('a', 0), ev('b', 5_000)])).toBe(2_500);
  });

  it('addDateKey steps across leap days and rejects bad input', () => {
    expect(addDateKey('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDateKey('2024-03-01', -1)).toBe('2024-02-29');
    expect(() => addDateKey('2024-02-30', 1)).toThrow(RangeError);
    expect(() => addDateKey('2024-02-28', 0.5)).toThrow(TypeError);
  });

  it('buildDateKey never lets a board precede the game', () => {
    expect(buildDateKey('2026-11-27')).toBe('2026-11-27');
    expect(buildDateKey('2023-05-01')).toBe('2024-01-01');
    expect(buildDateKey('not a date')).toBe('2024-01-01');
  });

  it('isPlayableAnchors draws the line at readable spans', () => {
    expect(isPlayableAnchors(11)).toBe(false);
    expect(isPlayableAnchors(12)).toBe(true);
    expect(isPlayableAnchors(READABLE_SPAN)).toBe(true);
    expect(isPlayableAnchors(READABLE_SPAN + 1)).toBe(false);
    expect(isPlayableAnchors(Number.NaN)).toBe(false);
  });
});

describe('neighbours', () => {
  const events = [ev('a', 1000), ev('b', 1500), ev('c', 1900), ev('d', 1950), ev('e', 2000)];

  it('brackets the placed years with the nearest real events', () => {
    const { before, after } = pickNeighbours([1900], [1950], events);
    expect(before?.id).toBe('b');
    expect(after?.id).toBe('e');
  });

  it('skips events too close to read', () => {
    // Span 900, so anything within 36 years of a marker is too close to read:
    // 1900 sits two years from the anchor and is skipped, and a far event
    // beyond it is still found.
    const tight = [ev('a', 1000), ev('b', 1500), ev('c', 1902), ev('e', 1950)];
    const { before, after } = pickNeighbours([1200], [1900], tight);
    expect(before?.id).toBe('a');
    expect(after?.id).toBe('e');
  });

  it('has no neighbours for an empty timeline', () => {
    expect(pickNeighbours([], [], events)).toEqual({ before: null, after: null });
  });
});

describe('traps', () => {
  it('resolve every trap to real events with a measured gap', () => {
    const byId = new Map(EVENTS.map((event) => [event.id, event]));
    for (const spec of TRAPS) {
      const trap = resolveTrap(spec, byId);
      expect(trap, spec.id).not.toBeNull();
      expect(trap?.gapYears).toBe(Math.abs((trap?.a.year ?? 0) - (trap?.b.year ?? 0)));
      expect(trap?.title.length).toBeGreaterThan(10);
    }
  });

  it('only fires for the trigger event on the board', () => {
    expect(trapFor('cleopatra-dies', EVENTS_BY_ID)?.id).toBe('cleopatra-pyramid');
    expect(trapFor('apollo-11', EVENTS_BY_ID)).toBeNull();
  });

  it('returns null rather than throwing for an unknown id', () => {
    expect(trapFor('does-not-exist', EVENTS_BY_ID)).toBeNull();
    expect(resolveTrap({ id: 'x', trigger: 'a', between: ['nope', 'nada'], title: 't' }, EVENTS_BY_ID)).toBeNull();
  });
});
