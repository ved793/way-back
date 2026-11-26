import raw from './events.json';
import { loadEvents } from '../core/dataset';
import type { HistoryEvent } from '../core/types';

/**
 * The whole build-time dataset, validated on the first import. Invalid data
 * throws here, which fails the type-check/build before anything ships.
 */
export const EVENTS: readonly HistoryEvent[] = loadEvents(raw);

/** Lookup by id, for resolving traps and neighbours. */
export const EVENTS_BY_ID: ReadonlyMap<string, HistoryEvent> = new Map(EVENTS.map((event) => [event.id, event]));
