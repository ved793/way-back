import type { HistoryEvent } from './types';
import { daysBetween, isValidDateKey } from './board';
import { createRng, hashString } from './random';

/** Closest a neighbour may sit to the anchor. */
export const GENESIS_MIN_GAP = 12;
/** Farthest a neighbour may sit from the anchor. */
export const GENESIS_MAX_GAP = 150;

export function compareEvents(a: HistoryEvent, b: HistoryEvent): number {
  return a.year - b.year || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * How deep into history the anchor goes. Historical depth is tied to the run
 * of days since 2024-01-01 so the game walks backwards through time over the
 * months — modern anchors early, dinosaurs and pyramids now and then — rather
 * than "something from 1900" every single day.
 */
export function genesisIndex(dateKey: string): number {
  if (!isValidDateKey(dateKey)) throw new RangeError(`Invalid date "${dateKey}"`);
  const day = daysBetween('2024-01-01', dateKey);
  const bucket = Math.floor(11.3 * Math.log1p(Math.max(0, day)) - 30);
  return ((Math.round(bucket) % 14) + 14) % 14;
}

/** The event that starts today's timeline, chosen deterministically from the date. */
export function pickGenesis(dateKey: string, events: readonly HistoryEvent[]): HistoryEvent {
  const sorted = events.slice().sort(compareEvents);
  if (sorted.length === 0) throw new RangeError('Cannot pick a genesis without events');
  const index = genesisIndex(dateKey) % sorted.length;
  return sorted[index] as HistoryEvent;
}

/**
 * The two fixed anchors for a day: the genesis, plus one other real event far
 * enough away to give the axis a scale. Their distance sets the initial zoom.
 */
export function pickAnchors(dateKey: string, events: readonly HistoryEvent[]): { readonly anchors: readonly HistoryEvent[]; readonly genesis: HistoryEvent; readonly gap: number } {
  const genesis = pickGenesis(dateKey, events);
  const others = events.filter((event) => event.id !== genesis.id);
  const candidates = others.filter((event) => Math.abs(event.year - genesis.year) >= GENESIS_MIN_GAP);
  if (candidates.length === 0) throw new RangeError('Dataset has no event far enough from the genesis');
  const rng = createRng(hashString(`way-back:anchor:${dateKey}`));
  // Prefer a companion within the readable window; otherwise take the closest.
  const within = candidates
    .filter((event) => Math.abs(event.year - genesis.year) <= GENESIS_MAX_GAP)
    .sort(compareEvents);
  const pool = within.length > 0 ? within : candidates.slice().sort((a, b) => Math.abs(a.year - genesis.year) - Math.abs(b.year - genesis.year));
  const chosen = pool[Math.floor(rng() * pool.length)] as HistoryEvent;
  const gap = Math.abs(chosen.year - genesis.year);
  const anchors = [genesis, chosen].sort(compareEvents);
  return { anchors: Object.freeze(anchors), genesis, gap };
}

export interface Neighbours {
  /** Real events earlier than every placed event. */
  readonly before: HistoryEvent | null;
  /** Real events later than every placed event. */
  readonly after: HistoryEvent | null;
}

/**
 * Real events that bracket what the player has placed, so the spacing shows
 * the real interval: the nearest event outside the far edge on each side.
 * Events too close to a placed marker (or another anchor) to read are skipped.
 */
export function pickNeighbours(placedYears: readonly number[], anchorYears: readonly number[], events: readonly HistoryEvent[]): Neighbours {
  const taken = [...placedYears, ...anchorYears];
  if (taken.length === 0) return { before: null, after: null };
  const low = Math.min(...taken);
  const high = Math.max(...taken);
  const span = Math.max(1, high - low);
  const readable = Math.max(1, span * 0.04);
  const isClear = (year: number): boolean => taken.every((other) => Math.abs(other - year) > readable);
  const sorted = events.slice().sort(compareEvents);
  let before: HistoryEvent | null = null;
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const event = sorted[index];
    if (event && event.year < low && isClear(event.year)) {
      before = event;
      break;
    }
  }
  let after: HistoryEvent | null = null;
  for (const event of sorted) {
    if (event.year > high && isClear(event.year)) {
      after = event;
      break;
    }
  }
  return { before, after };
}

/**
 * Curated traps: a trigger event (must be on the board) and two real events
 * whose gap is measured from the dataset, so the numbers can never drift.
 */
export interface TrapSpec {
  readonly id: string;
  readonly trigger: string;
  readonly between: readonly [string, string];
  readonly title: string;
}

export const TRAPS: readonly TrapSpec[] = [
  { id: 'cleopatra-pyramid', trigger: 'cleopatra-dies', between: ['great-pyramid', 'apollo-11'], title: 'Cleopatra lived closer to the Moon landing than to the Great Pyramid.' },
  { id: 'shakespeare-jamestown', trigger: 'jamestown', between: ['shakespeare-dies', 'mayflower'], title: 'Shakespeare died just before the Mayflower sailed.' },
  { id: 'guillotine-star-wars', trigger: 'last-guillotine', between: ['star-wars', 'seinfeld-premiere'], title: 'France was still guillotining people the year Star Wars came out.' },
  { id: 'michelangelo-shakespeare', trigger: 'shakespeare-dies', between: ['michelangelo', 'shakespeare-born'], title: 'Michelangelo died the year Shakespeare was born.' },
  { id: 'oxford-aztec', trigger: 'oxford-teaching', between: ['oxford-teaching', 'aztec-empire'], title: 'Oxford had been teaching for two centuries before the Aztec Empire existed.' },
  { id: 'fax-civil-war', trigger: 'fax-machine', between: ['fax-machine', 'american-civil-war'], title: 'The fax machine was patented before the American Civil War and the telephone.' },
  { id: 'nintendo-olympics', trigger: 'nintendo', between: ['nintendo', 'olympics-1896'], title: 'Nintendo was founded seven years before the modern Olympics.' },
  { id: 'machu-picchu-press', trigger: 'machu-picchu', between: ['machu-picchu', 'printing-press'], title: 'Machu Picchu was being built right as Gutenberg was building his press.' },
  { id: 'dodo-mayflower', trigger: 'mayflower', between: ['mayflower', 'dodo-extinct'], title: 'The dodo was still alive sixty years after the Mayflower landed.' },
  { id: 'leonardo-beethoven', trigger: 'mona-lisa', between: ['columbus', 'mona-lisa'], title: 'The Mona Lisa was painted barely eleven years after Columbus sailed.' },
];

export interface Trap {
  readonly id: string;
  readonly title: string;
  readonly a: HistoryEvent;
  readonly b: HistoryEvent;
  readonly gapYears: number;
}

/** Resolve a trap into real events and a measured gap, or null if an id is missing. */
export function resolveTrap(spec: TrapSpec, byId: ReadonlyMap<string, HistoryEvent>): Trap | null {
  const a = byId.get(spec.between[0]);
  const b = byId.get(spec.between[1]);
  if (!a || !b) return null;
  return { id: spec.id, title: spec.title, a, b, gapYears: Math.abs(a.year - b.year) };
}

/** The trap to reveal after a round, if today's board contains its trigger. */
export function trapFor(eventId: string, byId: ReadonlyMap<string, HistoryEvent>): Trap | null {
  const spec = TRAPS.find((trap) => trap.trigger === eventId);
  return spec ? resolveTrap(spec, byId) : null;
}
