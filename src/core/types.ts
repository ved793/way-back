import type { Year } from './dates';

/** One historical event that can appear on a board. */
export interface HistoryEvent {
  /** Stable, URL-safe identifier, unique across the dataset. */
  readonly id: string;
  /** Astronomical authoring: 1616 = CE, -2560 = 2560 BCE. */
  readonly year: Year;
  /** One-line label shown on the card, e.g. "The Great Pyramid". */
  readonly label: string;
  /** Optional editorial gloss, revealed after the round. */
  readonly note?: string;
  /** Public citation for the year and label. Required. */
  readonly source: string;
}

export interface PlacedEvent {
  readonly event: HistoryEvent;
  /** Signed years from the anchor (negative = earlier than anchor). */
  readonly offset: number;
}

export interface Board {
  /** YYYY-MM-DD in UTC. Seed for every choice on the board. */
  readonly dateKey: string;
  /** Player guesses, in the order they are presented. */
  readonly rounds: readonly HistoryEvent[];
  /** Reference points already on the timeline. Never scored. */
  readonly anchors: readonly HistoryEvent[];
}
