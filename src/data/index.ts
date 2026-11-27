import raw from './events.json';
import { assertShippable } from './gate';
import { BUILD_DATE } from './build';
import type { HistoryEvent } from '../core/types';

/**
 * The whole build-time dataset. It is validated on the first import; invalid
 * data throws here, so the game fails loudly at build/startup before anything
 * ships: `npm run build` ends with `vite build`, and the dataset check runs as
 * its first plugin step. The same checks run in `npm test`.
 */
export const EVENTS: readonly HistoryEvent[] = assertShippable(raw, { buildDate: BUILD_DATE });

/** Lookup by id, for resolving traps and neighbours. */
export const EVENTS_BY_ID: ReadonlyMap<string, HistoryEvent> = new Map(EVENTS.map((event) => [event.id, event]));
