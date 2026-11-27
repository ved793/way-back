import type { HistoryEvent } from './types';
import { dateKeyOf, daysBetween, isValidDateKey } from './board';
import { createRng, hashString } from './random';

/** Closest a neighbour may sit to the anchor. */
export const GENESIS_MIN_GAP = 12;
/** Farthest a neighbour may sit from the anchor. */
export const GENESIS_MAX_GAP = 150;

/**
 * Round 1 is scored from the anchor, so the anchor has to hold up on its own.
 * Prefer real events everyone can place; the deep past is for later rounds.
 */
export const GENESIS_ERAS = ['modern', 'earlyModern', 'medieval'] as const;
export type GenesisEra = (typeof GENESIS_ERAS)[number];

/**
 * Events only read clearly on a timeline with roughly year-level resolution.
 * One hundred thousand years end to end still shows "came much later"; a
 * 300-million-year axis does not.
 */
export const READABLE_SPAN = 100_000;

export function compareEvents(a: HistoryEvent, b: HistoryEvent): number {
  return a.year - b.year || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Which era the anchor is drawn from, tied to the run of days since
 * 2024-01-01 so the game walks backwards through the centuries over the months
 * rather than "something from 1900" every single day. It never goes past the
 * Medieval era: round 1 is scored from the anchor, so round 1 has to be
 * playable on its own.
 */
export function genesisIndex(dateKey: string): number {
  if (!isValidDateKey(dateKey)) throw new RangeError(`Invalid date "${dateKey}"`);
  const day = daysBetween('2024-01-01', dateKey);
  return ((Math.max(0, day) % GENESIS_ERAS.length) + GENESIS_ERAS.length) % GENESIS_ERAS.length;
}

export function genesisEra(dateKey: string): GenesisEra {
  return GENESIS_ERAS[genesisIndex(dateKey)] as GenesisEra;
}

/**
 * Round 1 is scored from the anchor, so the anchor never leaves the last
 * thousand years — history everyone has a feel for. The deep past (pyramids,
 * dinosaurs) is still fair game in later rounds.
 */
export function eraOfYear(year: number): GenesisEra | null {
  if (year >= 1800) return 'modern';
  if (year >= 1500) return 'earlyModern';
  if (year >= 1000) return 'medieval';
  return null;
}

/** A neighbour for an anchor: a real event that is itself near the present. */
function eraDistance(a: HistoryEvent, b: HistoryEvent): number {
  const order: readonly (GenesisEra | null)[] = ['medieval', 'earlyModern', 'modern'];
  const ia = order.indexOf(eraOfYear(a.year));
  const ib = order.indexOf(eraOfYear(b.year));
  if (ia < 0 || ib < 0) return Number.POSITIVE_INFINITY;
  return Math.abs(ia - ib);
}

/** The era whose pool an anchor of this year would come from, or null. */
export function anchorEraOf(year: number): GenesisEra | null {
  return eraOfYear(year);
}

/**
 * Events from a run of at least ANCHOR_RUN events inside an era. A lone event
 * in a thinly covered century makes a lonely axis; a run always has company.
 */
export const ANCHOR_RUN = 4;

export function eraRuns(events: readonly HistoryEvent[], era: GenesisEra): HistoryEvent[] {
  const sorted = events.filter((event) => eraOfYear(event.year) === era);
  const runs: HistoryEvent[][] = [];
  let run: HistoryEvent[] = [];
  for (const event of sorted) {
    const previous = run[run.length - 1];
    if (previous && (event.year - previous.year > GENESIS_MAX_GAP || event.id === previous.id)) {
      if (run.length >= ANCHOR_RUN) runs.push(run);
      run = [];
    }
    run.push(event);
  }
  if (run.length >= ANCHOR_RUN) runs.push(run);
  return runs.flat();
}

/** Roughly every tenth calendar day gets a new anchor within its era. */
export const GENESIS_ROTATION_DAYS = 10;

/**
 * The event that starts today's timeline, chosen deterministically from the
 * date. Within an era the anchor rotates every GENESIS_ROTATION_DAYS days, so
 * a run of modern days is a run of different modern stories rather than the
 * same one repeated. Falls forward to the next era, then to any event, when
 * the preferred era has nothing to offer.
 */
export function pickGenesis(dateKey: string, events: readonly HistoryEvent[]): HistoryEvent {
  const sorted = events.slice().sort(compareEvents);
  if (sorted.length === 0) throw new RangeError('Cannot pick a genesis without events');
  const day = Math.max(0, daysBetween('2024-01-01', dateKey));
  const rotation = Math.floor(day / GENESIS_ROTATION_DAYS);
  const preferred = genesisIndex(dateKey);
  let pool: readonly HistoryEvent[] = sorted;
  for (let offset = 0; offset < GENESIS_ERAS.length; offset += 1) {
    const era = GENESIS_ERAS[(preferred + offset) % GENESIS_ERAS.length] as GenesisEra;
    const inEra = eraRuns(sorted, era);
    if (inEra.length > 0) {
      pool = inEra;
      break;
    }
  }
  const index = rotation % pool.length;
  return pool[index] as HistoryEvent;
}

/** A readable anchor pair: far enough to see, close enough to read. */
export function isPlayableAnchors(gap: number): boolean {
  return Number.isFinite(gap) && gap >= GENESIS_MIN_GAP && gap <= READABLE_SPAN;
}

/** The biggest anchor distance that is still readable for this dataset. */
export function maxAnchorGap(events: readonly HistoryEvent[]): number {
  const years = events.map((event) => event.year).sort((a, b) => a - b);
  let largest = 0;
  for (let index = 1; index < years.length; index += 1) {
    largest = Math.max(largest, (years[index] as number) - (years[index - 1] as number));
  }
  return Math.max(GENESIS_MIN_GAP, Math.min(READABLE_SPAN, Math.floor(largest / 2)));
}

/** A day that is a whole number of calendar days after `dateKey`. */
export function addDateKey(dateKey: string, days: number): string {
  if (!isValidDateKey(dateKey)) throw new RangeError(`Invalid date "${dateKey}"`);
  if (!Number.isInteger(days)) throw new TypeError('addDateKey expects an integer number of days');
  const base = Date.parse(`${dateKey}T00:00:00.000Z`);
  return dateKeyOf(new Date(base + days * 86_400_000));
}

/**
 * The day's board cannot be read on a timeline. On a daily board this can only
 * fire if the dataset itself is unplayable, which the build-time checks reject.
 */
export class UnplayableBoardError extends RangeError {
  readonly dateKey: string;
  constructor(dateKey: string) {
    super(`The dataset has no events close enough to build a readable board for ${dateKey}`);
    this.name = 'UnplayableBoardError';
    this.dateKey = dateKey;
  }
}

/** Walk back day by day to the newest board that is readable. */
export function playableDateKey(dateKey: string, events: readonly HistoryEvent[], limit = 400): string {
  if (!isValidDateKey(dateKey)) throw new RangeError(`Invalid date "${dateKey}"`);
  let candidate = dateKey;
  for (let step = 0; step <= limit; step += 1) {
    try {
      if (isPlayableAnchors(pickAnchors(candidate, events).gap)) return candidate;
    } catch (error) {
      if (!(error instanceof UnplayableBoardError)) throw error;
    }
    candidate = addDateKey(candidate, -1);
  }
  throw new UnplayableBoardError(dateKey);
}

/** The first day this build has boards for, never before 2024-01-01. */
export function buildDateKey(buildDate: string): string {
  return isValidDateKey(buildDate) && buildDate >= '2024-01-01' ? buildDate : '2024-01-01';
}

/**
 * The two fixed anchors for a day: the genesis, plus one other real event far
 * enough away to give the axis a scale. Their distance sets the initial zoom.
 * Throws UnplayableBoardError rather than hand back a board nobody can read.
 */
export function pickAnchors(dateKey: string, events: readonly HistoryEvent[]): { readonly anchors: readonly HistoryEvent[]; readonly genesis: HistoryEvent; readonly gap: number } {
  const genesis = pickGenesis(dateKey, events);
  const others = events.filter((event) => event.id !== genesis.id);
  // A companion from the anchor's own era first: an event a century away is a
  // fair question, an event a thousand years away is a different game. Only
  // when the era has nothing close enough do we widen the search.
  const inEra = others.filter(
    (event) => Math.abs(event.year - genesis.year) >= GENESIS_MIN_GAP && eraDistance(event, genesis) === 0,
  );
  const candidates = inEra.length > 0
    ? inEra
    : others.filter((event) => Math.abs(event.year - genesis.year) >= GENESIS_MIN_GAP && eraOfYear(event.year) !== null);
  if (candidates.length === 0) throw new UnplayableBoardError(dateKey);
  const rng = createRng(hashString(`way-back:anchor:${dateKey}`));
  // Prefer a companion within the readable window; otherwise take the closest
  // at least, and refuse a board whose axis would span geological time.
  const within = candidates
    .filter((event) => Math.abs(event.year - genesis.year) <= GENESIS_MAX_GAP)
    .sort(compareEvents);
  const pool = within.length > 0 ? within : candidates.slice().sort((a, b) => Math.abs(a.year - genesis.year) - Math.abs(b.year - genesis.year));
  const chosen = pool[Math.floor(rng() * pool.length)] as HistoryEvent;
  const gap = Math.abs(chosen.year - genesis.year);
  if (!isPlayableAnchors(gap)) throw new UnplayableBoardError(dateKey);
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
  { id: 'cleopatra-pyramid', trigger: 'cleopatra-dies', between: ['great-pyramid', 'cleopatra-dies'], title: 'Cleopatra lived closer to the Moon landing than to the Great Pyramid.' },
  { id: 'mona-lisa-pyramid', trigger: 'mona-lisa', between: ['great-pyramid', 'mona-lisa'], title: 'The Mona Lisa is closer in time to us than to the Great Pyramid.' },
  { id: 'shakespeare-jamestown', trigger: 'jamestown', between: ['jamestown', 'shakespeare-dies'], title: 'Shakespeare was still alive when Jamestown was founded.' },
  { id: 'guillotine-star-wars', trigger: 'last-guillotine', between: ['last-guillotine', 'star-wars'], title: 'France was still guillotining people the year Star Wars came out.' },
  { id: 'michelangelo-shakespeare', trigger: 'shakespeare-dies', between: ['michelangelo', 'shakespeare-born'], title: 'Michelangelo died the year Shakespeare was born.' },
  { id: 'oxford-aztec', trigger: 'oxford-teaching', between: ['oxford-teaching', 'aztec-empire'], title: 'Oxford had been teaching for two centuries before the Aztec Empire existed.' },
  { id: 'fax-civil-war', trigger: 'fax-machine', between: ['fax-machine', 'american-civil-war'], title: 'The fax machine was patented before the American Civil War and the telephone.' },
  { id: 'nintendo-olympics', trigger: 'nintendo', between: ['nintendo', 'olympics-1896'], title: 'Nintendo was founded almost a decade before the modern Olympics.' },
  { id: 'machu-picchu-press', trigger: 'machu-picchu', between: ['machu-picchu', 'printing-press'], title: 'Machu Picchu was being built right as Gutenberg was building his press.' },
  { id: 'dodo-mayflower', trigger: 'mayflower', between: ['mayflower', 'dodo-extinct'], title: 'The dodo was still alive sixty years after the Mayflower landed.' },
  { id: 'columbus-mona-lisa', trigger: 'mona-lisa', between: ['columbus', 'mona-lisa'], title: 'The Mona Lisa was painted barely eleven years after Columbus sailed.' },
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
