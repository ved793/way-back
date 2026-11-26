import type { Board, HistoryEvent } from './types';
import { ROUND_COUNT } from './board';
import {
  advanceStreak,
  compareToStored,
  gradeFor,
  scoreBoard,
  scorePlacement,
  type Grade,
  type RoundResult,
  type ScoreResult,
  type ShareOutcome,
  type StreakInfo,
} from './score';
import { daysBetween } from './board';
import { cleanName, pruneDaily, saveState, type PersistedState, type StorageLike } from './storage';

export type GamePhase = 'idle' | 'playing' | 'revealed' | 'finished';

export interface Reveal {
  readonly event: HistoryEvent;
  readonly guessYear: number;
  readonly miss: number;
  readonly round: number;
  readonly total: number;
  /** Years between this round and the previous one, if the player has played before. */
  readonly previousEvent: HistoryEvent | null;
  readonly previousYear: number | null;
  readonly last: boolean;
}

export interface FinishSummary {
  readonly score: ScoreResult;
  readonly outcome: ShareOutcome | null;
  readonly streak: StreakInfo;
  readonly bestScore: number | null;
  readonly newBest: boolean;
  readonly name: string;
}

export type GameEvent =
  | { readonly type: 'start' }
  | { readonly type: 'place'; readonly offset: number }
  | { readonly type: 'advance' }
  | { readonly type: 'reset' };

export interface GameSnapshot {
  readonly phase: GamePhase;
  readonly board: Board;
  readonly results: readonly RoundResult[];
  readonly reveal: Reveal | null;
  readonly summary: FinishSummary | null;
  readonly name: string;
  readonly totalMiss: number;
}

/** How far the final miss is rounded for storage, so the number matches the screen. */
export function roundMiss(miss: number): number {
  return Math.round(miss);
}

export class GameStore {
  private phase: GamePhase = 'idle';
  private results: RoundResult[] = [];
  private reveal: Reveal | null = null;
  private summary: FinishSummary | null = null;
  private saved = false;
  private current: PersistedState;
  private playerName: string;

  constructor(
    readonly board: Board,
    readonly anchorYear: number,
    state: PersistedState,
    private readonly storage: StorageLike,
    private readonly todayKey: string,
    private readonly eventsById: ReadonlyMap<string, HistoryEvent>,
    private readonly now: () => string = () => todayKey,
  ) {
    this.current = state;
    this.playerName = state.name;
  }

  snapshot(): GameSnapshot {
    return {
      phase: this.phase,
      board: this.board,
      results: this.results.slice(),
      reveal: this.reveal,
      summary: this.summary,
      name: this.playerName,
      totalMiss: this.results.reduce((sum, result) => sum + result.miss, 0),
    };
  }

  currentRound(): HistoryEvent | null {
    if (this.phase !== 'playing') return null;
    return this.board.rounds[this.results.length] ?? null;
  }

  dispatch(event: GameEvent): GameSnapshot {
    switch (event.type) {
      case 'start':
        if (this.phase === 'idle') this.phase = 'playing';
        break;
      case 'place':
        this.place(event.offset);
        break;
      case 'advance':
        this.advance();
        break;
      case 'reset':
        this.phase = 'playing';
        this.results = [];
        this.reveal = null;
        this.summary = null;
        this.saved = false;
        break;
    }
    return this.snapshot();
  }

  private place(offset: number): void {
    if (this.phase !== 'playing') throw new Error(`Cannot place during phase "${this.phase}"`);
    if (!Number.isFinite(offset)) throw new RangeError('offset must be finite');
    const round = this.board.rounds[this.results.length];
    if (!round) throw new Error('No round left to place');
    const result = scorePlacement({ event: round, offset }, this.anchorYear);
    this.results.push(result);
    const last = this.results.length >= this.board.rounds.length;
    this.phase = last ? 'finished' : 'revealed';
    const previous = this.results.length >= 2 ? this.results[this.results.length - 2] : undefined;
    const previousEvent = previous ? this.eventsById.get(previous.eventId) ?? null : null;
    this.reveal = {
      event: round,
      guessYear: result.guessYear,
      miss: result.miss,
      round: this.results.length,
      total: this.board.rounds.length,
      previousEvent,
      previousYear: previousEvent ? previousEvent.year : null,
      last,
    };
    if (last) this.finish();
  }

  private advance(): void {
    if (this.phase !== 'revealed') return;
    this.phase = 'playing';
    this.reveal = null;
  }

  private finish(): void {
    if (this.saved) return;
    const score = scoreBoard(this.board, this.anchorYear, this.results);
    const storedDaily = this.current.daily[this.todayKey];
    const outcome = compareToStored(score.totalMiss, storedDaily);
    const streak = advanceStreak(this.current.lastPlayed ?? undefined, this.todayKey, this.current.streak, this.current.bestStreak, daysBetween);
    const dailyValue = storedDaily === undefined ? score.totalMiss : Math.min(storedDaily, score.totalMiss);
    const daily = pruneDaily({ ...this.current.daily, [this.todayKey]: dailyValue });
    const bestScore = this.current.bestScore === null ? score.totalMiss : Math.min(this.current.bestScore, score.totalMiss);
    const next: PersistedState = {
      version: 1,
      name: this.playerName,
      streak: streak.current,
      bestStreak: streak.best,
      lastPlayed: this.todayKey,
      bestScore,
      daily,
    };
    this.current = next;
    saveState(this.storage, next);
    this.saved = true;
    this.summary = {
      score: { ...score, rounds: score.rounds.map((round) => ({ ...round, miss: roundMiss(round.miss) })) },
      outcome,
      streak,
      bestScore,
      newBest: storedDaily === undefined || score.totalMiss < storedDaily,
      name: this.playerName,
    };
  }

  /** Update the display name. Stored locally only, never sent anywhere. */
  setName(raw: string): string {
    const name = cleanName(raw);
    this.playerName = name;
    this.current = { ...this.current, name };
    saveState(this.storage, this.current);
    return name;
  }

  grade(): Grade | null {
    return this.summary ? this.summary.score.grade : null;
  }
}

export { gradeFor, ROUND_COUNT };
