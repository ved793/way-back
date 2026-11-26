import type { Year } from './dates';

/** Horizontal room reserved for labels at either end of the axis, in pixels. */
export interface AxisGeometry {
  readonly width: number;
  readonly padding: number;
}

export interface AxisRange {
  readonly start: Year;
  readonly end: Year;
}

/** Width used when a viewport reports a nonsense number. */
export const FALLBACK_WIDTH = 720;
export const MIN_WIDTH = 240;
export const MAX_WIDTH = 4000;

/** The axis never zooms closer than this, so a 1-year gap still reads as a gap. */
export const MIN_SPAN = 4;
/** Nor wider than this: 300 million years covers every event in the dataset. */
export const MAX_SPAN = 300_000_000;

/**
 * How far past the anchor/edge the empty timeline initially reaches, as a
 * fraction of the current span. Wide enough to leave the first round room to
 * drop somewhere clearly wrong (and funny) as well as somewhere right.
 */
export const BASE_PAD_FRACTION = 0.75;

export function clampWidth(width: number | undefined): number {
  if (typeof width !== 'number' || !Number.isFinite(width)) return FALLBACK_WIDTH;
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)));
}

/** Clamp a span to the playable zoom range, keeping its sign. */
export function clampSpan(span: number): number {
  if (!Number.isFinite(span)) return MIN_SPAN * 2;
  const magnitude = Math.min(MAX_SPAN, Math.max(MIN_SPAN, Math.abs(span)));
  return span < 0 ? -magnitude : magnitude;
}

/**
 * The range to display. It grows to include anchors and everything placed,
 * and always keeps the anchor comfortably inside — never jammed at a label.
 */
export function axisRange(anchorYear: Year, years: readonly Year[], padFraction = BASE_PAD_FRACTION): AxisRange {
  if (!Number.isFinite(anchorYear)) throw new RangeError('anchorYear must be finite');
  if (!Number.isFinite(padFraction) || padFraction < 0.05 || padFraction > 5) {
    throw new RangeError('padFraction must be between 0.05 and 5');
  }
  const low = Math.min(anchorYear, ...years);
  const high = Math.max(anchorYear, ...years);
  const span = clampSpan(Math.max(high - low, MIN_SPAN));
  const pad = span * padFraction;
  return { start: Math.floor(low - pad), end: Math.ceil(high + pad) };
}

/** Pixel position of a year on the axis; the anchor is excluded from geometry. */
export function yearToX(year: Year, range: AxisRange, geometry: AxisGeometry): number {
  const usable = geometry.width - geometry.padding * 2;
  return geometry.padding + ((year - range.start) / (range.end - range.start)) * usable;
}

/** Inverse of yearToX, clamped to the drawn axis (a finger can overshoot). */
export function xToYear(x: number, range: AxisRange, geometry: AxisGeometry): Year {
  const usable = geometry.width - geometry.padding * 2;
  const clampedX = Math.min(geometry.width - geometry.padding, Math.max(geometry.padding, x));
  return range.start + ((clampedX - geometry.padding) / usable) * (range.end - range.start);
}

/**
 * The zoom for the current round. The first round is generous; later rounds
 * narrow to roughly the player's own spread, floored at the initial zoom, so
 * the timeline keeps zooming in as your knowledge gets better.
 */
export function fitSpan(years: readonly Year[], initialSpan: number): number {
  if (!Number.isFinite(initialSpan) || initialSpan <= 0) throw new RangeError('initialSpan must be positive');
  const years2 = years.filter((year) => Number.isFinite(year));
  const low = years2.length > 0 ? Math.min(...years2) : 0;
  const high = years2.length > 0 ? Math.max(...years2) : 0;
  const used = high - low;
  return clampSpan(Math.max(initialSpan, used * 1.3, MIN_SPAN));
}

/** Where neighbouring real events sit relative to the player's choices. */
export function neighbourOffsets(anchorYear: Year, placedYears: readonly Year[], neighbours: readonly Year[]): number[] {
  const taken = [...placedYears, anchorYear];
  return neighbours.map((year) => {
    const clash = taken.some((other) => Math.abs(other - year) <= Math.max(1, Math.abs(year) * 0.015));
    return clash ? Number.NaN : year - anchorYear;
  });
}
