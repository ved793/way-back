import { describe, expect, it, vi } from 'vitest';
import { createRng, hashString, randomInt, shuffle } from '../src/core/random';
import { buildBoard, ROUND_COUNT } from '../src/core/board';
import { EVENTS } from '../src/data/events';

const take = (seed: number, count: number): number[] => {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng());
};

describe('hashString', () => {
  it('is stable and unsigned for known seeds', () => {
    expect(hashString('way-back:2026-11-27')).toBe(hashString('way-back:2026-11-27'));
    const hash = hashString('way-back:2024-01-01');
    expect(Number.isInteger(hash)).toBe(true);
    expect(hash).toBeGreaterThanOrEqual(0);
    expect(hash).toBeLessThan(2 ** 32);
  });

  it('separates dates by at least one bit', () => {
    const seeds = Array.from({ length: 3650 }, (_, day) =>
      hashString(`way-back:${new Date(Date.UTC(2024, 0, 1) + day * 86_400_000).toISOString().slice(0, 10)}`),
    );
    expect(new Set(seeds).size).toBe(seeds.length);
  });
});

describe('createRng', () => {
  it('produces the same stream for the same seed, every time', () => {
    expect(take(42, 20)).toEqual(take(42, 20));
    expect(take(7, 20)).not.toEqual(take(42, 20));
  });

  it('stays in [0, 1)', () => {
    for (const value of take(hashString('x'), 2000)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('does not depend on Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    take(11, 10);
    shuffle(EVENTS, createRng(3));
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('shuffle', () => {
  it('keeps every item and never mutates the input', () => {
    const input = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
    const result = shuffle(input, createRng(9));
    expect(result).not.toBe(input);
    expect(result.slice().sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('is deterministic and handles empty and single-item arrays', () => {
    expect(shuffle([1, 2, 3, 4, 5], createRng(1))).toEqual(shuffle([1, 2, 3, 4, 5], createRng(1)));
    expect(shuffle([], createRng(1))).toEqual([]);
    expect(shuffle(['only'], createRng(1))).toEqual(['only']);
  });
});

describe('randomInt', () => {
  it('stays within inclusive bounds', () => {
    const rng = createRng(5);
    for (let i = 0; i < 500; i += 1) {
      const value = randomInt(rng, 3, 7);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(7);
      expect(Number.isInteger(value)).toBe(true);
    }
  });

  it('handles a single-value range and rejects invalid ones', () => {
    expect(randomInt(createRng(1), 4, 4)).toBe(4);
    expect(() => randomInt(createRng(1), 5, 4)).toThrow(RangeError);
    expect(() => randomInt(createRng(1), 1.5, 4)).toThrow(TypeError);
  });
});

describe('board determinism per date', () => {
  it('gives every device the same five rounds for a day', () => {
    const board = buildBoard('2026-11-27', EVENTS);
    const again = buildBoard('2026-11-27', EVENTS);
    expect(board.rounds.map((event) => event.id)).toEqual(again.rounds.map((event) => event.id));
    expect(board.rounds).toHaveLength(ROUND_COUNT);
  });

  it('does not depend on the order events are supplied in', () => {
    const reversed = EVENTS.slice().reverse();
    expect(buildBoard('2026-11-27', reversed).rounds.map((event) => event.id)).toEqual(
      buildBoard('2026-11-27', EVENTS).rounds.map((event) => event.id),
    );
  });

  it('gives a different board on a different day', () => {
    const a = buildBoard('2026-11-27', EVENTS).rounds.map((event) => event.id).join();
    const b = buildBoard('2026-11-28', EVENTS).rounds.map((event) => event.id).join();
    expect(a).not.toBe(b);
  });
});
