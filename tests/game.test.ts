import { describe, expect, it } from 'vitest';
import { GameStore, roundMiss } from '../src/core/game';
import { buildBoard } from '../src/core/board';
import { emptyState, loadState, memoryStorage, saveState, STORAGE_KEY } from '../src/core/storage';
import type { Board, HistoryEvent } from '../src/core/types';

const ev = (id: string, year: number): HistoryEvent => ({ id, year, label: id, source: 'https://en.wikipedia.org/wiki/X' });
const board = (): Board => ({
  dateKey: '2026-11-27',
  anchors: [ev('anchor', 1000)],
  rounds: [ev('r0', 1100), ev('r1', 2000), ev('r2', 900), ev('r3', 1969), ev('r4', 1500)],
});
/** The exact JSON written, before load-time sanitising. */
const rawState = (storage: ReturnType<typeof memoryStorage>): { daily: Record<string, number>; bestScore: number | null; streak: number; lastPlayed: string | null } =>
  JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}') as { daily: Record<string, number>; bestScore: number | null; streak: number; lastPlayed: string | null };
const byId = (b: Board): Map<string, HistoryEvent> => new Map([...b.anchors, ...b.rounds].map((event) => [event.id, event]));
const make = (storage = memoryStorage(), today = '2026-11-27', anchor = 1000) => {
  const b = board();
  return new GameStore(b, anchor, loadState(storage), storage, today, byId(b));
};
/** Play every remaining round, guessing exactly right every time. */
const playFrom = (game: GameStore): void => {
  const b = board();
  let placed = game.snapshot().results.length;
  while (placed < b.rounds.length) {
    const round = b.rounds[placed] as HistoryEvent;
    if (game.snapshot().phase === 'revealed') game.dispatch({ type: 'advance' });
    game.dispatch({ type: 'place', offset: round.year - 1000 });
    placed += 1;
  }
};
const playPerfect = (game: GameStore): void => {
  game.dispatch({ type: 'start' });
  playFrom(game);
};

describe('a five-round run', () => {
  it('moves idle → playing → revealed → … → finished', () => {
    const game = make();
    expect(game.snapshot().phase).toBe('idle');
    expect(game.dispatch({ type: 'start' }).phase).toBe('playing');
    expect(game.currentRound()?.id).toBe('r0');
    for (let round = 0; round < 4; round += 1) {
      const snap = game.dispatch({ type: 'place', offset: 0 });
      expect(snap.phase).toBe('revealed');
      expect(snap.reveal?.round).toBe(round + 1);
      expect(snap.reveal?.total).toBe(5);
      expect(snap.reveal?.last).toBe(false);
      game.dispatch({ type: 'advance' });
      expect(game.snapshot().phase).toBe('playing');
    }
    const last = game.dispatch({ type: 'place', offset: 0 });
    expect(last.phase).toBe('finished');
    expect(last.reveal?.last).toBe(true);
    expect(last.results).toHaveLength(5);
    expect(last.summary).not.toBeNull();
  });

  it('scores each round from the anchor and shows the previous round', () => {
    const game = make();
    game.dispatch({ type: 'start' });
    const first = game.dispatch({ type: 'place', offset: 100 });
    expect(first.reveal).toMatchObject({ guessYear: 1100, miss: 0 });
    expect(first.reveal?.previousEvent).toBeNull();
    game.dispatch({ type: 'advance' });
    const second = game.dispatch({ type: 'place', offset: 0 });
    expect(second.reveal?.previousEvent?.id).toBe('r0');
    expect(second.reveal?.previousYear).toBe(1100);
    expect(second.reveal?.miss).toBe(1000);
  });

  it('a perfect run scores zero and grades as a Seer', () => {
    const game = make();
    playPerfect(game);
    const summary = game.snapshot().summary;
    expect(summary?.score.totalMiss).toBe(0);
    expect(summary?.score.grade).toBe('seer');
    expect(summary?.score.rounds.map((round) => round.miss)).toEqual([0, 0, 0, 0, 0]);
    expect(game.grade()).toBe('seer');
  });

  it('saves the score and streak to localStorage on the last round only', () => {
    const storage = memoryStorage();
    const game = make(storage);
    game.dispatch({ type: 'start' });
    // A guess is relative to the anchor, then to the previous guess.
    game.dispatch({ type: 'place', offset: 100 });
    // Saving happens on the last round; the first reveal keeps no score.
    expect(loadState(storage).daily).toEqual({});
    playFrom(game);
    expect(game.snapshot().phase).toBe('finished');
    const saved = rawState(storage);
    expect(saved.daily['2026-11-27']).toBe(0);
    expect(saved.bestScore).toBe(0);
    expect(saved.streak).toBe(1);
    expect(saved.lastPlayed).toBe('2026-11-27');
  });

  it('keeps the best score of the day when the player does worse', () => {
    const storage = memoryStorage();
    saveState(storage, { ...emptyState(), daily: { '2026-11-27': 10 }, bestScore: 10, streak: 0, bestStreak: 0, lastPlayed: null });
    const game = make(storage, '2026-11-27', 1000);
    game.dispatch({ type: 'start' });
    // A later run: 0 years off is better than the 10 already stored.
    playFrom(game);
    const summary = game.snapshot().summary;
    expect(summary?.outcome).toBe('beat');
    expect(summary?.newBest).toBe(true);
    expect(rawState(storage).daily['2026-11-27']).toBe(0);
  });

  it('reports a run worse than the day\'s best without overwriting it', () => {
    const storage = memoryStorage();
    saveState(storage, { ...emptyState(), daily: { '2026-11-27': 1 }, bestScore: 1 });
    const game = make(storage);
    game.dispatch({ type: 'start' });
    // A deliberately wild run: every guess lands on the anchor's year.
    const b = board();
    for (const round of b.rounds) {
      void round;
      game.dispatch({ type: 'place', offset: 0 });
      game.dispatch({ type: 'advance' });
    }
    const summary = game.snapshot().summary;
    expect(summary!.score.totalMiss).toBeGreaterThan(1);
    expect(summary?.outcome).toBe('missed');
    expect(summary?.newBest).toBe(false);
    expect(rawState(storage).daily['2026-11-27']).toBe(1);
    expect(rawState(storage).bestScore).toBe(1);
  });

  it('replays a day without saving twice or inflating the streak', () => {
    const storage = memoryStorage();
    const game = make(storage);
    playPerfect(game);
    const firstSave = rawState(storage);
    game.dispatch({ type: 'reset' });
    expect(game.snapshot().phase).toBe('playing');
    playPerfect(game);
    expect(rawState(storage).streak).toBe(firstSave.streak);
    expect(rawState(storage).daily).toEqual(firstSave.daily);
  });

  it('continues a streak played yesterday', () => {
    const storage = memoryStorage();
    saveState(storage, { ...emptyState(), streak: 3, bestStreak: 3, lastPlayed: '2026-11-26' });
    const game = make(storage);
    game.dispatch({ type: 'start' });
    playFrom(game);
    expect(rawState(storage).streak).toBe(4);
  });

  it('rounds the stored miss so the number matches the screen', () => {
    const game = make();
    game.dispatch({ type: 'start' });
    expect(roundMiss(0.4)).toBe(0);
    expect(roundMiss(0.5)).toBe(1);
    expect(game.dispatch({ type: 'place', offset: 100.4 }).reveal?.miss).toBe(0);
  });
});

describe('guards', () => {
  it('cannot place before the game starts or while showing a reveal', () => {
    const game = make();
    expect(() => game.dispatch({ type: 'place', offset: 0 })).toThrow(/idle/);
    game.dispatch({ type: 'start' });
    game.dispatch({ type: 'place', offset: 0 });
    expect(() => game.dispatch({ type: 'place', offset: 0 })).toThrow(/revealed/);
  });

  it('rejects a non-finite offset', () => {
    const game = make();
    game.dispatch({ type: 'start' });
    expect(() => game.dispatch({ type: 'place', offset: Number.NaN })).toThrow(RangeError);
    expect(() => game.dispatch({ type: 'place', offset: Number.POSITIVE_INFINITY })).toThrow(RangeError);
  });

  it('advance does nothing outside a reveal', () => {
    const game = make();
    game.dispatch({ type: 'start' });
    expect(game.dispatch({ type: 'advance' }).phase).toBe('playing');
    expect(game.dispatch({ type: 'start' }).phase).toBe('playing');
  });

  it('has no current round once finished', () => {
    const game = make();
    playPerfect(game);
    expect(game.currentRound()).toBeNull();
  });
});

describe('display name', () => {
  it('is cleaned, stored locally and never leaves the store', () => {
    const storage = memoryStorage();
    const game = make(storage);
    expect(game.setName('   Ada   Lovelace  ')).toBe('Ada Lovelace');
    expect(loadState(storage).name).toBe('Ada Lovelace');
    expect(game.snapshot().name).toBe('Ada Lovelace');
  });

  it('stays a plain string even when it looks like markup', () => {
    const game = make();
    expect(game.setName('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror');
  });

  it('can be cleared back to anonymous', () => {
    const storage = memoryStorage();
    const game = make(storage);
    game.setName('Ada');
    expect(game.setName('')).toBe('');
    expect(loadState(storage).name).toBe('');
  });
});

describe('board wiring', () => {
  it('plays the shipped board end to end', () => {
    const b = buildBoard('2026-11-27', Array.from({ length: 30 }, (_, index) => ev(`e${index}`, 1000 + index * 10)), { anchors: 0, rounds: 5 });
    const game = new GameStore(b, 1000, emptyState(), memoryStorage(), '2026-11-27', byId(b));
    game.dispatch({ type: 'start' });
    for (const round of b.rounds) {
      game.dispatch({ type: 'place', offset: round.year - 1000 });
      game.dispatch({ type: 'advance' });
    }
    expect(game.snapshot().summary?.score.totalMiss).toBe(0);
  });
});
