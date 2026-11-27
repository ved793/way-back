import type { Board, HistoryEvent } from './types';
import { createRng, hashString, shuffle } from './random';

export const ROUND_COUNT = 5;

export interface BoardOptions {
  /** How many anchor events sit on the timeline before the first round. */
  readonly anchors?: number;
  readonly rounds?: number;
}

/** UTC calendar day as YYYY-MM-DD. Never the visitor's local midnight. */
export function dateKeyOf(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new RangeError('dateKeyOf received an invalid date');
  return date.toISOString().slice(0, 10);
}

export function isValidDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [year, month, day] = key.split('-').map(Number) as [number, number, number];
  if (month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

/** Parse YYYY-MM-DD as a UTC midnight Date, or null if malformed. */
export function parseDateKey(key: string): Date | null {
  if (!isValidDateKey(key)) return null;
  return new Date(`${key}T00:00:00.000Z`);
}

export function addDays(date: Date, days: number): Date {
  if (!Number.isInteger(days)) throw new TypeError('addDays expects an integer');
  const next = new Date(date.getTime() + days * 86_400_000);
  if (Number.isNaN(next.getTime())) throw new RangeError('addDays overflowed the date range');
  return next;
}

/** Whole calendar days between two date keys (b - a). */
export function daysBetween(aKey: string, bKey: string): number {
  const a = parseDateKey(aKey);
  const b = parseDateKey(bKey);
  if (!a || !b) throw new RangeError('daysBetween expects YYYY-MM-DD keys');
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/**
 * Build the board for a calendar day. Deterministic: same day + same dataset =>
 * the same board, on every device, in every time zone.
 */
export function buildBoard(dateKey: string, events: readonly HistoryEvent[], options: BoardOptions = {}): Board {
  if (!isValidDateKey(dateKey)) throw new RangeError(`Invalid board date "${dateKey}"`);
  const anchorsRequired = options.anchors ?? 1;
  const roundsRequired = options.rounds ?? ROUND_COUNT;
  // Zero anchors is valid: the board's rounds then come from a pool that
  // already excludes the fixed events drawn on the timeline.
  if (!Number.isInteger(anchorsRequired) || anchorsRequired < 0) {
    throw new RangeError('Anchor count must be a whole number of 0 or more');
  }
  if (!Number.isInteger(roundsRequired) || roundsRequired < 1) {
    throw new RangeError('A board needs at least one round');
  }
  const needed = anchorsRequired + roundsRequired;
  // Sorted by id first, so the board depends on the day and the dataset — not
  // on the order the caller happens to hand the events over in.
  const unique = uniqueById(events).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (unique.length < needed) {
    throw new RangeError(`Need ${needed} distinct events to build a board, dataset has ${unique.length}`);
  }
  const rng = createRng(hashString(`way-back:${dateKey}`));
  const picked = shuffle(unique, rng).slice(0, needed);
  return {
    dateKey,
    anchors: Object.freeze(picked.slice(0, anchorsRequired)),
    rounds: Object.freeze(picked.slice(anchorsRequired)),
  };
}

function uniqueById(events: readonly HistoryEvent[]): HistoryEvent[] {
  const seen = new Set<string>();
  const result: HistoryEvent[] = [];
  for (const event of events) {
    if (!seen.has(event.id)) {
      seen.add(event.id);
      result.push(event);
    }
  }
  return result;
}
