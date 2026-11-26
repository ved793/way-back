import type { Year } from './dates';

/**
 * Markers on a timeline are drawn to scale; their labels are not. This keeps
 * label boxes from colliding without ever moving the marker itself.
 */
export interface LabelBox {
  readonly x: number;
  readonly y: number;
}

export interface LabelItem {
  readonly id: string;
  readonly x: number;
  readonly width: number;
}

/** Rows of labels, top (0) to bottom. */
export const LABEL_ROWS = 3;
export const LABEL_GAP = 6;

export function assignLabelRows(items: readonly LabelItem[], rowHeight: number): Map<string, LabelBox> {
  if (!Number.isFinite(rowHeight) || rowHeight <= 0) throw new RangeError('rowHeight must be positive');
  const placed: Map<string, LabelBox> = new Map();
  const occupied: { left: number; right: number }[][] = Array.from({ length: LABEL_ROWS }, () => []);
  const ordered = items.slice().sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const item of ordered) {
    const width = Math.max(0, item.width);
    const left = item.x - width / 2 - LABEL_GAP / 2;
    const right = item.x + width / 2 + LABEL_GAP / 2;
    let row = 0;
    while (row < LABEL_ROWS && occupied[row]?.some((box) => box.right > left && box.left < right)) {
      row += 1;
    }
    if (row >= LABEL_ROWS) row = LABEL_ROWS - 1;
    occupied[row]?.push({ left, right });
    placed.set(item.id, { x: item.x, y: -row * rowHeight });
  }
  return placed;
}

/** Rough width of a label drawn in an 11px serif face. */
export function estimateTextWidth(text: string, fontSize = 11): number {
  let units = 0;
  for (const character of text) {
    if (character === ' ') units += 0.28;
    else if (/[ilI.,'|:;!]/.test(character)) units += 0.26;
    else if (/[mwMW]/.test(character)) units += 0.9;
    else if (/[A-Z]/.test(character)) units += 0.68;
    else if (/[0-9]/.test(character)) units += 0.56;
    else units += 0.52;
  }
  return units * fontSize;
}

export function readableYears(year: Year): string {
  return year < 0 ? `${Math.abs(year)} BCE` : String(year);
}
