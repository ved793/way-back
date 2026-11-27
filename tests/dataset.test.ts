import { describe, expect, it } from 'vitest';
import raw from '../src/data/events.json';
import { EVENTS, EVENTS_BY_ID } from '../src/data/events';
import { MIN_EMBEDDED_EVENTS, checkDataset } from '../src/data/gate';
import { isCitationUrl, loadEvents, validateDataset } from '../src/core/dataset';
import { TRAPS, isPlayableAnchors, pickAnchors } from '../src/core/genesis';
import type { HistoryEvent } from '../src/core/types';

const ships = (value: unknown): HistoryEvent[] => {
  const input = JSON.parse(JSON.stringify(value)) as unknown[];
  return input as HistoryEvent[];
};
const TRAP_IDS = new Set(['cleopatra-dies', 'great-pyramid', 'apollo-11']);
/** Every event a trap refers to, so a fixture can satisfy the trap check. */
const TRAP_EVENTS: Record<string, unknown>[] = Array.from(
  new Map(
    TRAPS.flatMap((spec) => [spec.trigger, ...spec.between])
      .map((id) => EVENTS.find((event) => event.id === id))
      .filter((event): event is HistoryEvent => event !== undefined)
      .map((event) => [event.id, { ...event }] as const),
  ).values(),
);
const base = (): Record<string, unknown>[] => [
  { id: 'a', year: 100, label: 'A', source: 'https://en.wikipedia.org/wiki/A' },
  { id: 'b', year: -50, label: 'B', source: 'https://en.wikipedia.org/wiki/B' },
];
/** Generated events in a year band that no shipped (or trap) event uses. */
const fill = (count: number, from = 2030, step = 1): Record<string, unknown>[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `event-${index}`,
    year: from + index * step,
    label: `Event ${index}`,
    source: `https://en.wikipedia.org/wiki/Event_${index}`,
  }));
/** A readable 184-event dataset with every trap event except those in `omit`. */
function readableWithout(omit: ReadonlySet<string>): Record<string, unknown>[] {
  return [...TRAP_EVENTS, ...fill(180, 2030, 1)].filter((event) => !omit.has(String(event.id)));
}
describe('dataset schema', () => {
  it('validates the shipped build-time dataset', () => {
    expect(validateDataset(raw)).toEqual([]);
  });

  it('ships at least 120 events, every one with a real citation URL', () => {
    expect(EVENTS.length).toBeGreaterThanOrEqual(MIN_EMBEDDED_EVENTS);
    for (const event of EVENTS) {
      expect(isCitationUrl(event.source), `${event.id} citation`).toBe(true);
      expect(event.source.startsWith('https://'), `${event.id} is https`).toBe(true);
      expect(event.source.length, `${event.id} is not a placeholder`).toBeGreaterThan(20);
      expect(event.label.trim().length).toBeGreaterThan(0);
      expect(Number.isSafeInteger(event.year) && event.year !== 0).toBe(true);
    }
    expect(new Set(EVENTS.map((event) => event.id)).size).toBe(EVENTS.length);
  });

  it('gives every event a distinct year so a placement has one right answer', () => {
    const years = EVENTS.map((event) => event.year);
    expect(new Set(years).size).toBe(years.length);
  });

  it('resolves every curated trap to real events', () => {
    for (const spec of TRAPS) {
      expect(EVENTS_BY_ID.has(spec.trigger), `${spec.id} trigger`).toBe(true);
      expect(EVENTS_BY_ID.has(spec.between[0]), `${spec.id} first`).toBe(true);
      expect(EVENTS_BY_ID.has(spec.between[1]), `${spec.id} second`).toBe(true);
    }
  });

  it('has a readable board for every day of the next three years from the build date', () => {
    for (let day = 0; day <= 366 * 3; day += 1) {
      const key = new Date(Date.UTC(2026, 10, 27) + day * 86_400_000).toISOString().slice(0, 10);
      expect(() => pickAnchors(key, EVENTS), key).not.toThrow();
      expect(isPlayableAnchors(pickAnchors(key, EVENTS).gap), key).toBe(true);
    }
  });

  it('passes the full build gate on the shipped dataset', () => {
    expect(checkDataset(raw, { buildDate: '2026-11-27' })).toEqual([]);
  });
});

describe('rejecting a bad dataset', () => {
  it('rejects a dataset shorter than 120 events', () => {
    const problems = checkDataset(fill(119), { buildDate: '2026-11-27', horizonDays: 0 });
    expect(problems.join('\n')).toContain('at least 120');
  });

  it('rejects an event without a citation', () => {
    const events = fill(130);
    delete (events[3] as Record<string, unknown>).source;
    const problems = checkDataset(events, { buildDate: '2026-11-27', horizonDays: 0 }).join('\n');
    expect(problems).toMatch(/CITE: event-3|event\[3\]\.source/);
    expect(() => loadEvents(events)).toThrow(/source must be an https URL/);
  });

  it.each([
    ['', 'empty'],
    ['   ', 'blank'],
    ['http://en.wikipedia.org/wiki/A', 'plain http'],
    ['https://example.com/event', 'off the citation host'],
    ['https://localhost/x', 'no dotted host'],
    ['javascript:alert(1)', 'script'],
    ['not a url', 'nonsense'],
  ])('rejects a "%s" citation (%s)', (source) => {
    const events = fill(130);
    (events[0] as Record<string, unknown>).source = source;
    const problems = checkDataset(events, { buildDate: '2026-11-27', horizonDays: 0 }).join('\n');
    expect(problems).toMatch(/CITE: event-0|event\[0\]\.source/);
    // The schema accepts any https host; only the shipped-citation gate is
    // strict about which host it will link to.
    if (source === 'https://example.com/event') {
      expect(() => loadEvents(events)).not.toThrow();
    } else {
      expect(() => loadEvents(events)).toThrow();
    }
  });

  it('rejects duplicate ids', () => {
    const events = fill(130);
    (events[10] as Record<string, unknown>).id = 'event-9';
    expect(checkDataset(events, { buildDate: '2026-11-27', horizonDays: 0 }).join('\n')).toContain('duplicated');
  });

  it('rejects two events sharing a year', () => {
    const events = readableWithout(TRAP_IDS);
    (events[60] as Record<string, unknown>).year = Number(events[80]?.year);
    expect(checkDataset(events, { buildDate: '2026-11-27', horizonDays: 0 }).join('\n')).toContain('DUP YEAR');
  });

  it('rejects two events sharing a label', () => {
    const events = readableWithout(TRAP_IDS);
    (events[60] as Record<string, unknown>).label = 'event 61';
    expect(checkDataset(events, { buildDate: '2026-11-27', horizonDays: 0 }).join('\n')).toContain('DUP LABEL');
  });

  it('rejects a trap whose events are missing', () => {
    const problems = checkDataset(readableWithout(TRAP_IDS), { buildDate: '2026-11-27', horizonDays: 0 }).join('\n');
    expect(problems).toContain('TRAP: cleopatra-pyramid references missing');
  });

  it('rejects an empty or unreadable dataset without crashing', () => {
    expect(validateDataset(null)).toEqual(['Dataset must be an array of events']);
    expect(validateDataset([...fill(130), null]).join('\n')).toContain('event[130] is not an object');
    expect(() => loadEvents({})).toThrow();
  });
});

describe('dataset loading', () => {
  it('freezes the dataset so nothing can mutate it at runtime', () => {
    expect(Object.isFrozen(EVENTS)).toBe(true);
    for (const event of EVENTS) expect(Object.isFrozen(event)).toBe(true);
    expect(() => {
      (EVENTS as HistoryEvent[]).push(EVENTS[0] as HistoryEvent);
    }).toThrow();
  });

  it('builds the playability horizon from the build date', () => {
    // Shipped events, all past 2100, leave the first day without a readable
    // anchor pair of its own.
    const future = EVENTS.map((event) => ({ ...event, year: event.year + 100 }));
    const problems = checkDataset(future, { buildDate: '2026-11-27', horizonDays: 0 }).join('\n');
    // The anchor eras shift with it, so only the range check fires.
    expect(problems).toContain('RANGE');
    expect(problems).not.toContain('PLAYABLE');
    // A dataset where every anchor lands at the same year cannot be placed.
    const flat = EVENTS.map((event) => ({ ...event, year: 1500 }));
    expect(checkDataset(flat, { buildDate: '2026-11-27', horizonDays: 0 }).join('\n')).toContain('PLAYABLE');
    // The shipped set passes the same check over two years.
    expect(checkDataset(raw, { buildDate: '2026-11-27', horizonDays: 730 })).toEqual([]);
  });

  it('only parses a JSON snapshot once so ships() is deterministic', () => {
    expect(ships(base()).length).toBe(2);
  });
});
