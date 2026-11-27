import { describe, expect, it } from 'vitest';
import {
  assertYear,
  eraOf,
  formatMiss,
  formatSpan,
  formatYear,
  yearsBetween,
} from '../src/core/dates';
import { prettyDate, formatGap, eraHint, gradeBlurb, outcomeLine } from '../src/ui/copy';

describe('formatYear', () => {
  it.each([
    [1616, '1616'],
    [0, '0'],
    [1, '1'],
    [-30, '30 BCE'],
    [-1, '1 BCE'],
    [-2560, '2,560 BCE'],
    [-999_999, '999,999 BCE'],
    [-1_000_000, '1 million years ago'],
    [-3_200_000, '3.2 million years ago'],
    [-66_000_000, '66 million years ago'],
    [-150_000_000, '150 million years ago'],
  ])('formats %i as "%s"', (year, expected) => {
    expect(formatYear(year)).toBe(expected);
  });

  it('refuses years that are not safe integers', () => {
    expect(() => formatYear(1.5)).toThrow(TypeError);
    expect(() => formatYear(Number.NaN)).toThrow(TypeError);
    expect(() => formatYear(Number.POSITIVE_INFINITY)).toThrow(TypeError);
    expect(() => formatYear(Number.MAX_SAFE_INTEGER + 2)).toThrow(TypeError);
    expect(() => formatYear('1616' as unknown as number)).toThrow(TypeError);
    expect(() => assertYear(undefined)).toThrow(TypeError);
    expect(() => assertYear(2024)).not.toThrow();
  });
});

describe('yearsBetween', () => {
  it('is a signed-free distance in both directions', () => {
    expect(yearsBetween(1616, 1620)).toBe(4);
    expect(yearsBetween(1620, 1616)).toBe(4);
    expect(yearsBetween(-30, 1969)).toBe(1999);
    expect(yearsBetween(1969, -30)).toBe(1999);
  });

  it('is zero for the same year and rejects garbage', () => {
    expect(yearsBetween(1492, 1492)).toBe(0);
    expect(() => yearsBetween(1492, 1.2)).toThrow(TypeError);
  });
});

describe('formatSpan', () => {
  it.each([
    [0, '0 years'],
    [1, '1 year'],
    [2, '2 years'],
    [900, '900 years'],
    [1_000, '1,000 years'],
    [1_234_567, '1.2 million years'],
  ])('formats %i as "%s"', (span, expected) => {
    expect(formatSpan(span)).toBe(expected);
  });

  it('rounds and rejects negatives or non-numbers', () => {
    expect(formatSpan(1.4)).toBe('1 year');
    expect(formatSpan(1.6)).toBe('2 years');
    expect(() => formatSpan(-1)).toThrow(RangeError);
    expect(() => formatSpan(Number.NaN)).toThrow(RangeError);
    expect(() => formatSpan(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('formatMiss', () => {
  it.each([
    [0, 'exact'],
    [0.4, 'exact'],
    [1, '1 year off'],
    [7, '7 years off'],
    [189, '189 years off'],
    [190, '2 centuries off'],
    [149, '149 years off'],
    [1_000, '10 centuries off'],
    [2_500_000, '2.5 million years off'],
  ])('formats a %i-year miss as "%s"', (miss, expected) => {
    expect(formatMiss(miss)).toBe(expected);
  });

  it('rejects a negative or invalid miss', () => {
    expect(() => formatMiss(-3)).toThrow(RangeError);
    expect(() => formatMiss(Number.NaN)).toThrow(RangeError);
  });
});

describe('eras', () => {
  it.each([
    [-100_000_000, 'ancient'],
    [-801, 'ancient'],
    [-800, 'medieval'],
    [1096, 'medieval'],
    [1499, 'medieval'],
    [1500, 'earlyModern'],
    [1799, 'earlyModern'],
    [1800, 'modern'],
    [2024, 'modern'],
  ] as const)('puts %i in the %s era', (year, era) => {
    expect(eraOf(year)).toBe(era);
    expect(eraHint(year).length).toBeGreaterThan(0);
  });

  it('rejects a non-integer year', () => {
    expect(() => eraOf(1.5)).toThrow(TypeError);
  });
});

describe('UI copy helpers', () => {
  it('prints a calendar day in UTC, never the visitor time zone', () => {
    expect(prettyDate('2026-11-27')).toBe('Friday, 27 November 2026');
    expect(prettyDate('2024-01-01')).toBe('Monday, 1 January 2024');
  });

  it('formats gaps the way the reveal reads them', () => {
    expect(formatGap(1)).toBe('1 year');
    expect(formatGap(12)).toBe('12 years');
    expect(formatGap(4_529)).toBe('4,529 years');
    expect(formatGap(2_530_000)).toBe('2.5 million years');
  });

  it('describes grades and outcomes without promising a new best falsely', () => {
    expect(gradeBlurb(50)).toContain('lecture');
    expect(gradeBlurb(5_001)).toContain('stranger');
    expect(outcomeLine('beat', true)).toBe('A new best for today.');
    expect(outcomeLine('missed', false)).toBe('Your best for today is still the one to beat.');
    expect(outcomeLine('matched', false)).toContain('Exactly matched');
  });
});
