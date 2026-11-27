import { loadEvents, validateDataset } from '../core/dataset';
import type { HistoryEvent } from '../core/types';
import { addDateKey, buildDateKey, isPlayableAnchors, pickAnchors, TRAPS, resolveTrap } from '../core/genesis';

/**
 * Everything the shipped dataset must satisfy, checked in one place. `index.ts`
 * runs `assertShippable(raw)` on import (so `npm run build` fails before an
 * invalid dataset can ship) and the tests run the same function plus the
 * optional network check for citation pages.
 */
export const MIN_EMBEDDED_EVENTS = 120;
/** How far ahead of the build date the dataset must stay playable. */
export const PLAYABLE_DAYS = 366 * 3;

export interface GateOptions {
  /** The UTC day the bundle is built on, YYYY-MM-DD. */
  readonly buildDate: string;
  readonly horizonDays?: number;
}

/** Structural checks that need no network. Returns every problem found. */
export function checkDataset(raw: unknown, options: GateOptions): string[] {
  // Structural problems (and an event with no real citation) come straight
  // from the schema validator, so the build log lists every one at once.
  const structural = validateDataset(raw);
  if (structural.length > 0) return structural;
  const events: readonly HistoryEvent[] = loadEvents(raw);
  const problems: string[] = [];
  if (events.length < MIN_EMBEDDED_EVENTS) {
    problems.push(`DATASET: only ${events.length} events, ${MIN_EMBEDDED_EVENTS} are required`);
  }

  const byId = new Map(events.map((event) => [event.id, event]));
  const firstYear = new Map<number, string>();
  const firstLabel = new Map<string, string>();
  for (const event of events) {
    if (!/^https:\/\/en\.wikipedia\.org\/wiki\/\S+$/.test(event.source)) {
      problems.push(`CITE: ${event.id} has no Wikipedia-facing https citation (${event.source})`);
    }
    const earlier = firstYear.get(event.year);
    if (earlier !== undefined) {
      problems.push(`DUP YEAR: ${earlier} and ${event.id} are both ${event.year}; a tie cannot be placed exactly`);
    } else {
      firstYear.set(event.year, event.id);
    }
    const labelKey = event.label.trim().toLowerCase();
    const twin = firstLabel.get(labelKey);
    if (twin !== undefined) {
      problems.push(`DUP LABEL: ${twin} and ${event.id} share the label "${event.label}"`);
    } else {
      firstLabel.set(labelKey, event.id);
    }
  }
  if (Math.max(...events.map((event) => event.year)) > 2100) {
    problems.push('RANGE: an event is dated after 2100');
  }
  for (const spec of TRAPS) {
    const resolved = resolveTrap(spec, byId);
    if (!resolved) {
      const missing = [spec.trigger, ...spec.between].filter((id) => !byId.has(id));
      problems.push(`TRAP: ${spec.id} references missing event(s) ${missing.join(', ')}`);
    }
  }

  const firstDay = buildDateKey(options.buildDate);
  const horizon = options.horizonDays ?? PLAYABLE_DAYS;
  let unplayable = 0;
  let firstBad = '';
  for (let day = 0; day <= horizon; day += 1) {
    const key = addDateKey(firstDay, day);
    let gap: number | null = null;
    try {
      gap = pickAnchors(key, events).gap;
    } catch {
      /* recorded below */
    }
    if (gap === null || !isPlayableAnchors(gap)) {
      unplayable += 1;
      if (!firstBad) firstBad = key;
    }
  }
  if (unplayable > 0) {
    problems.push(`PLAYABLE: ${unplayable} of ${horizon + 1} days have no readable board (first: ${firstBad})`);
  }
  return problems;
}

/** Throw with every problem listed, so the build log says what to fix. */
export function assertShippable(raw: unknown, options: GateOptions): readonly HistoryEvent[] {
  const problems = checkDataset(raw, options);
  if (problems.length > 0) {
    throw new Error(`WAY BACK dataset is not shippable:\n${problems.slice(0, 40).join('\n')}`);
  }
  return loadEvents(raw);
}
