import { describe, expect, it } from 'vitest';
import {
  GRADE_LABEL,
  advanceStreak,
  compareToStored,
  formatScore,
  gradeFor,
  scoreBoard,
  scorePlacement,
  shareText,
  type RoundResult,
} from '../src/core/score';
import { daysBetween } from '../src/core/board';
import type { Board, HistoryEvent } from '../src/core/types';

const ev = (id: string, year: number): HistoryEvent => ({ id, year, label: id, source: 'https://en.wikipedia.org/wiki/X' });
const board = (years: number[]): Board => ({
  dateKey: '2026-11-27',
  anchors: [ev('anchor', 1000)],
  rounds: years.map((year, index) => ev(`r${index}`, year)),
});
const result = (eventId: string, miss: number): RoundResult => ({ eventId, guessYear: 0, actualYear: 0, miss });

describe('scorePlacement', () => {
  it('measures the miss as years between the guessed year and the real one', () => {
    expect(scorePlacement({ event: ev('a', 1969), offset: 969 }, 1000)).toMatchObject({ guessYear: 1969, actualYear: 1969, miss: 0 });
    expect(scorePlacement({ event: ev('a', 1969), offset: 869 }, 1000).miss).toBe(100);
    expect(scorePlacement({ event: ev('a', 100), offset: 900 }, 1000).miss).toBe(1800);
  });

  it('works backwards from an ancient anchor and for BCE events', () => {
    expect(scorePlacement({ event: ev('pyramid', -2560), offset: -2500 }, -60).guessYear).toBe(-2560);
    expect(scorePlacement({ event: ev('pyramid', -2560), offset: -2500 }, -60).miss).toBe(0);
    expect(scorePlacement({ event: ev('b', -100), offset: -20 }, 0).miss).toBe(80);
  });

  it('rounds a fractional offset to a whole year instead of half a year', () => {
    const placed = scorePlacement({ event: ev('a', 1500), offset: 0.6 }, 1000);
    expect(placed.guessYear).toBe(1001);
    expect(placed.miss).toBe(499);
  });

  it('rejects a non-finite offset or a non-integer anchor', () => {
    expect(() => scorePlacement({ event: ev('a', 1), offset: Number.NaN }, 0)).toThrow(RangeError);
    expect(() => scorePlacement({ event: ev('a', 1), offset: Number.POSITIVE_INFINITY }, 0)).toThrow(RangeError);
    expect(() => scorePlacement({ event: ev('a', 1), offset: 1 }, 1.5)).toThrow(TypeError);
  });
});

describe('gradeFor', () => {
  it.each([
    [0, 'seer'],
    [50, 'seer'],
    [51, 'historian'],
    [500, 'historian'],
    [501, 'student'],
    [5_000, 'student'],
    [5_001, 'lost'],
    [66_000_000, 'lost'],
  ] as const)('grades a %i-year total as %s', (total, grade) => {
    expect(gradeFor(total)).toBe(grade);
    expect(GRADE_LABEL[grade]).toBeTruthy();
  });

  it('rejects a negative or invalid total', () => {
    expect(() => gradeFor(-1)).toThrow(RangeError);
    expect(() => gradeFor(Number.NaN)).toThrow(RangeError);
  });
});

describe('formatScore', () => {
  it('reads as a clause with thousands separated', () => {
    expect(formatScore(0)).toBe('0 years off');
    expect(formatScore(1_234)).toBe('1,234 years off');
    expect(formatScore(12.6)).toBe('13 years off');
    expect(() => formatScore(-1)).toThrow(RangeError);
  });
});

describe('scoreBoard', () => {
  it('sums the rounds in board order and keeps the worst round', () => {
    const scored = scoreBoard(board([1500, 1100, 5000]), 1000, [result('r0', 500), result('r1', 100), result('r2', 4000)]);
    expect(scored.rounds.map((round) => round.eventId)).toEqual(['r0', 'r1', 'r2']);
    expect(scored.totalMiss).toBe(4600);
    expect(scored.maxMiss).toBe(4000);
    expect(scored.grade).toBe('student');
  });

  it('orders the results by the board, not by the order they arrive in', () => {
    const scored = scoreBoard(board([1500, 1100]), 1000, [result('r1', 100), result('r0', 500)]);
    expect(scored.rounds.map((round) => round.eventId)).toEqual(['r0', 'r1']);
  });

  it('rejects a round that was scored twice', () => {
    expect(() => scoreBoard(board([1500, 1100]), 1000, [result('r0', 1), result('r0', 2)])).toThrow(/scored twice/);
  });

  it('rejects a board with an unscored round', () => {
    expect(() => scoreBoard(board([1500, 1100]), 1000, [result('r0', 1)])).toThrow(/never scored/);
  });

  it('handles an empty board as a perfect score', () => {
    expect(scoreBoard(board([]), 1000, [])).toMatchObject({ totalMiss: 0, maxMiss: 0, grade: 'seer' });
  });
});

describe('compareToStored', () => {
  it('is null on the first run of the day', () => {
    expect(compareToStored(10, undefined)).toBeNull();
  });

  it.each([
    [9, 10, 'beat'],
    [10, 10, 'matched'],
    [11, 10, 'missed'],
  ] as const)('a run of %i against %i stored is "%s"', (run, stored, outcome) => {
    expect(compareToStored(run, stored)).toBe(outcome);
  });
});

describe('advanceStreak', () => {
  it('starts at one for a first-ever play', () => {
    expect(advanceStreak(undefined, '2026-11-27', 0, 0, daysBetween)).toEqual({ current: 1, best: 1 });
  });

  it('continues a run played on the previous day', () => {
    expect(advanceStreak('2026-11-26', '2026-11-27', 4, 9, daysBetween)).toEqual({ current: 5, best: 9 });
    expect(advanceStreak('2024-02-28', '2024-02-29', 1, 1, daysBetween)).toEqual({ current: 2, best: 2 });
  });

  it('replaying the same day does not inflate the streak', () => {
    expect(advanceStreak('2026-11-27', '2026-11-27', 3, 3, daysBetween)).toEqual({ current: 3, best: 3 });
  });

  it('resets to one after a missed day', () => {
    expect(advanceStreak('2026-11-25', '2026-11-27', 9, 12, daysBetween)).toEqual({ current: 1, best: 12 });
    expect(advanceStreak('2026-11-27', '2026-11-25', 9, 12, daysBetween)).toEqual({ current: 1, best: 12 });
  });

  it('repairs a corrupted stored streak', () => {
    expect(advanceStreak('2026-11-26', '2026-11-27', -4, Number.NaN, daysBetween)).toEqual({ current: 1, best: 1 });
  });
});

describe('shareText', () => {
  it('is one date line and one mark per round, with no extras', () => {
    const scored = scoreBoard(board([1500, 1100, 5000]), 1000, [result('r0', 0), result('r1', 10), result('r2', 5_000)]);
    const text = shareText('2026-11-27', scored, 'beat');
    expect(text.split('\n')[0]).toBe('WAY BACK 2026-11-27 · 5010 years off  (beat)');
    expect(text.split('\n')[1]).toBe('🎯🟩🟥');
    expect(text.includes('http')).toBe(false);
  });

  it('omits the outcome suffix on a first run', () => {
    const scored = scoreBoard(board([1100]), 1000, [result('r0', 25)]);
    expect(shareText('2026-11-27', scored, null)).toBe('WAY BACK 2026-11-27 · 25 years off\n🟨');
  });
});
