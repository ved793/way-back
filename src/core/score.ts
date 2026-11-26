import type { PlacedEvent, Board } from './types';
import { assertYear, yearsBetween } from './dates';

export interface RoundResult {
  readonly eventId: string;
  readonly guessYear: number;
  readonly actualYear: number;
  readonly miss: number;
}

export interface ScoreResult {
  readonly rounds: readonly RoundResult[];
  readonly totalMiss: number;
  /** Added to the persisted best score, never higher than this. */
  readonly maxMiss: number;
  readonly grade: Grade;
}

export type Grade = 'seer' | 'historian' | 'student' | 'lost';

/** Score a placement: the error is how many years the guessed year misses by. */
export function scorePlacement(summary: Pick<PlacedEvent, 'event' | 'offset'>, anchorYear: number): RoundResult {
  assertYear(anchorYear);
  if (!Number.isFinite(summary.offset)) throw new RangeError('offset must be a finite number');
  const guessYear = anchorYear + Math.round(summary.offset);
  const miss = yearsBetween(guessYear, summary.event.year);
  return {
    eventId: summary.event.id,
    guessYear,
    actualYear: summary.event.year,
    miss,
  };
}

export function gradeFor(totalMiss: number): Grade {
  if (!Number.isFinite(totalMiss) || totalMiss < 0) throw new RangeError('totalMiss must be >= 0');
  if (totalMiss <= 50) return 'seer';
  if (totalMiss <= 500) return 'historian';
  if (totalMiss <= 5000) return 'student';
  return 'lost';
}

export const GRADE_LABEL: Readonly<Record<Grade, string>> = {
  seer: 'Seer',
  historian: 'Historian',
  student: 'Student',
  lost: 'Lost in Time',
};

/**
 * Finish the board. Every round must be scored exactly once and no event may
 * be scored twice.
 */
export function scoreBoard(board: Board, anchorYear: number, results: readonly RoundResult[]): ScoreResult {
  const byId = new Map<string, RoundResult>();
  for (const result of results) {
    if (byId.has(result.eventId)) throw new Error(`Event ${result.eventId} was scored twice`);
    byId.set(result.eventId, result);
  }
  const ordered: RoundResult[] = [];
  for (const round of board.rounds) {
    const result = byId.get(round.id);
    if (!result) throw new Error(`Event ${round.id} was never scored`);
    ordered.push(result);
  }
  const totalMiss = ordered.reduce((sum, result) => sum + result.miss, 0);
  const maxMiss = ordered.reduce((max, result) => Math.max(max, result.miss), 0);
  return { rounds: ordered, totalMiss, maxMiss, grade: gradeFor(totalMiss) };
}

export function formatScore(totalMiss: number): string {
  if (!Number.isFinite(totalMiss) || totalMiss < 0) {
    throw new RangeError('score must be a finite, non-negative number');
  }
  return `${Math.round(totalMiss).toLocaleString('en-US')} years off`;
}

export type ShareOutcome = 'beat' | 'matched' | 'missed';

/**
 * Compare a finished run against the score already saved for that day.
 * Returns null when there is no prior run, so a first attempt never reads as a
 * "beat" or a "miss".
 */
export function compareToStored(run: number, storedDaily: number | undefined): ShareOutcome | null {
  if (storedDaily === undefined) return null;
  if (run < storedDaily) return 'beat';
  if (run === storedDaily) return 'matched';
  return 'missed';
}

export interface StreakInfo {
  readonly current: number;
  readonly best: number;
}

/**
 * Advance the streak for a player who just finished `todayKey`.
 * A finished play yesterday continues the streak, a gap resets it to 1.
 */
export function advanceStreak(lastPlayedKey: string | undefined, todayKey: string, current: number, previousBest: number, daysBetweenFn: (a: string, b: string) => number): StreakInfo {
  const safeCurrent = Number.isInteger(current) && current > 0 ? current : 0;
  const safeBest = Number.isInteger(previousBest) && previousBest > 0 ? previousBest : 0;
  let next: number;
  if (!lastPlayedKey) {
    next = 1;
  } else if (lastPlayedKey === todayKey) {
    next = Math.max(safeCurrent, 1);
  } else {
    const gap = daysBetweenFn(lastPlayedKey, todayKey);
    next = gap === 1 ? safeCurrent + 1 : 1;
  }
  return { current: next, best: Math.max(safeBest, next) };
}

/** Daily share text, Wordle style. No links, no tracking, nothing personal. */
export function shareText(dateKey: string, score: ScoreResult, outcome: ShareOutcome | null): string {
  const marks = score.rounds.map((round) => (round.miss <= 0 ? '🎯' : round.miss <= 10 ? '🟩' : round.miss <= 100 ? '🟨' : '🟥')).join('');
  const suffix = outcome ? `  (${outcome})` : '';
  return `WAY BACK ${dateKey} · ${score.totalMiss} years off${suffix}\n${marks}`;
}
