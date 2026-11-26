/**
 * Calendar helpers. Years are plain integers in astronomical-ish authorship
 * terms: 1616 means 1616 CE and -2560 means 2560 BCE. The game never deals in
 * months, days or time zones, because history doesn't either.
 */

export type Year = number;

/** Throws when a year is not a safe integer, so a typo fails loudly. */
export function assertYear(year: unknown): asserts year is Year {
  if (typeof year !== 'number' || !Number.isSafeInteger(year)) {
    throw new TypeError(`Year must be a safe integer, received ${String(year)}`);
  }
}

/** "1616", "30 BCE", "3.2 million years ago". */
export function formatYear(year: Year): string {
  assertYear(year);
  if (year < 0) {
    const magnitude = -year;
    if (magnitude >= 1_000_000) {
      return `${trimNumber(magnitude / 1_000_000)} million years ago`;
    }
    return `${groupDigits(magnitude)} BCE`;
  }
  return String(year);
}

/** Signed distance between two years, in years. */
export function yearsBetween(a: Year, b: Year): number {
  assertYear(a);
  assertYear(b);
  return Math.abs(a - b);
}

/** "900 years", "1 year", "3.2 million years". */
export function formatSpan(years: number): string {
  if (!Number.isFinite(years) || years < 0) {
    throw new RangeError(`Span must be a finite, non-negative number, received ${years}`);
  }
  const rounded = Math.round(years);
  if (rounded >= 1_000_000) return `${trimNumber(rounded / 1_000_000)} million years`;
  return `${groupDigits(rounded)} ${rounded === 1 ? 'year' : 'years'}`;
}

export type Era = 'ancient' | 'medieval' | 'earlyModern' | 'modern';

/** Coarse era label used for the "hint" line on each card. */
export function eraOf(year: Year): Era {
  assertYear(year);
  if (year < -800) return 'ancient';
  if (year < 1500) return 'medieval';
  if (year < 1800) return 'earlyModern';
  return 'modern';
}

export const ERA_LABEL: Readonly<Record<Era, string>> = {
  ancient: 'Ancient',
  medieval: 'Medieval',
  earlyModern: 'Early Modern',
  modern: 'Modern',
};

/**
 * Wording for a single guess. Deliberately reflects the magnitude of the miss:
 * "nine centuries" lands harder than "900 years".
 */
export function formatMiss(years: number): string {
  if (!Number.isFinite(years) || years < 0) {
    throw new RangeError(`Miss must be a finite, non-negative number, received ${years}`);
  }
  const rounded = Math.round(years);
  if (rounded === 0) return 'exact';
  if (rounded >= 1_000_000) return `${trimNumber(rounded / 1_000_000)} million years off`;
  if (rounded >= 190) {
    const centuries = Math.round(rounded / 100);
    return `${groupDigits(centuries)} ${centuries === 1 ? 'century' : 'centuries'} off`;
  }
  return `${rounded} ${rounded === 1 ? 'year' : 'years'} off`;
}

function groupDigits(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function trimNumber(value: number): string {
  return String(Math.round(value * 10) / 10);
}
