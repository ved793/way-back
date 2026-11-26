import type { Year } from '../core/dates';
import { formatYear } from '../core/dates';
import { assignLabelRows, estimateTextWidth } from '../core/labels';
import { yearToX, type AxisGeometry, type AxisRange } from '../core/scale';

export type Tone = 'correct' | 'close' | 'far' | 'wild';

export function toneForMiss(miss: number): Tone {
  if (miss <= 0) return 'correct';
  if (miss <= 25) return 'close';
  if (miss <= 300) return 'far';
  return 'wild';
}

export interface AnchorMark {
  readonly id: string;
  readonly year: Year;
  readonly label: string;
}

export interface PlacedMark {
  readonly id: string;
  readonly year: Year;
  readonly guessYear: Year;
  readonly label: string;
  readonly miss: number;
  readonly tone: Tone;
}

export interface TimelineInput {
  readonly width: number;
  readonly height: number;
  readonly geometry: AxisGeometry;
  readonly range: AxisRange;
  readonly anchors: readonly AnchorMark[];
  readonly placed: readonly PlacedMark[];
  readonly neighbours: readonly AnchorMark[];
  readonly ghost?: { readonly year: Year } | null;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const LABEL_ROW = 14;

/** Build the whole timeline as SVG markup. Pure: no DOM side effects. */
export function renderTimelineSvg(input: TimelineInput): string {
  assertPositive(input.width, 'width');
  assertPositive(input.height, 'height');
  const { geometry, range } = input;
  const axisY = Math.round(input.height * 0.6);
  const parts: string[] = [];
  parts.push(
    `<svg class="timeline__svg" viewBox="0 0 ${fmt(input.width)} ${fmt(input.height)}" width="${fmt(input.width)}" height="${fmt(input.height)}" role="img" aria-label="${attr(describe(input))}" xmlns="${SVG_NS}" shape-rendering="geometricPrecision">`,
  );
  parts.push(
    '<defs><linearGradient id="axis-ink" x1="0" x2="1"><stop offset="0" stop-color="currentColor" stop-opacity="0"/><stop offset="0.12" stop-color="currentColor" stop-opacity="0.9"/><stop offset="0.88" stop-color="currentColor" stop-opacity="0.9"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>',
  );
  parts.push(`<line class="axis__rule" x1="${fmt(geometry.padding)}" x2="${fmt(input.width - geometry.padding)}" y1="${axisY}" y2="${axisY}" stroke="url(#axis-ink)" />`);
  parts.push(renderTicks(range, geometry, axisY, input.height));
  parts.push(renderNeighbours(input, axisY));
  parts.push(renderAnchors(input, axisY));
  parts.push(renderPlaced(input, axisY));
  if (input.ghost) parts.push(renderGhost(input, axisY));
  parts.push('</svg>');
  return parts.join('');
}

function labelRows(input: TimelineInput, axisY: number, which: 'above' | 'below'): Map<string, number> {
  const items = input.placed.map((placed) => {
    const x = yearToX(placed.year, input.range, input.geometry);
    const width = Math.max(estimateTextWidth(placed.label, 11), estimateTextWidth(formatYear(placed.year), 10));
    return { id: placed.id, x, width };
  });
  const rows = assignLabelRows(items, LABEL_ROW);
  const out = new Map<string, number>();
  for (const [id, box] of rows) out.set(id, axisY + box.y);
  void which;
  return out;
}

function renderPlaced(input: TimelineInput, axisY: number): string {
  const labelY = labelRows(input, axisY, 'below');
  return input.placed
    .map((placed) => {
      const x = yearToX(placed.year, input.range, input.geometry);
      const gx = yearToX(placed.guessYear, input.range, input.geometry);
      const ly = labelY.get(placed.id) ?? axisY;
      const parts = [
        `<g class="axis__placed axis__placed--${placed.tone}" transform="translate(${fmt(x)},${axisY})"><line y1="-22" y2="16" /><circle r="6.5" /><circle class="axis__placed-ring" r="10.5" /><text y="${fmt(ly - axisY)}" text-anchor="middle">${text(placed.label)}</text><text class="axis__placed-year" y="${fmt(ly - axisY + 13)}" text-anchor="middle">${text(formatYear(placed.year))}</text></g>`,
      ];
      if (Math.abs(gx - x) > 1) {
        parts.push(
          `<g class="axis__guess" transform="translate(${fmt(gx)},${axisY})"><line y1="12" y2="19" /><circle r="3.5" /><text y="32" text-anchor="middle">you: ${text(formatYear(placed.guessYear))}</text></g>`,
        );
      }
      return parts.join('');
    })
    .join('');
}

function renderAnchors(input: TimelineInput, axisY: number): string {
  return input.anchors
    .map((anchor) => {
      const x = yearToX(anchor.year, input.range, input.geometry);
      return `<g class="axis__anchor" transform="translate(${fmt(x)},${axisY})"><line y1="-26" y2="18" /><path d="M-6 -30 L6 -30 L0 -20 Z" /><text y="-38" text-anchor="middle">${text(anchor.label)}</text><text class="axis__anchor-year" y="-50" text-anchor="middle">${text(formatYear(anchor.year))}</text></g>`;
    })
    .join('');
}

function renderNeighbours(input: TimelineInput, axisY: number): string {
  return input.neighbours
    .map((neighbour) => {
      const x = yearToX(neighbour.year, input.range, input.geometry);
      return `<g class="axis__neighbour" transform="translate(${fmt(x)},${axisY})"><line y1="-12" y2="12" /><circle r="2.8" /><text y="-18" text-anchor="middle">${text(neighbour.label)}</text><text class="axis__neighbour-year" y="26" text-anchor="middle">${text(formatYear(neighbour.year))}</text></g>`;
    })
    .join('');
}

function renderGhost(input: TimelineInput, axisY: number): string {
  const ghost = input.ghost;
  if (!ghost) return '';
  const x = yearToX(ghost.year, input.range, input.geometry);
  return `<g class="axis__ghost" transform="translate(${fmt(x)},${axisY})" aria-hidden="true"><line y1="-34" y2="22" /><circle r="9" /><text y="-42" text-anchor="middle">${text(formatYear(ghost.year))}</text></g>`;
}

function describe(input: TimelineInput): string {
  const anchors = input.anchors.map((anchor) => `${anchor.label}, ${formatYear(anchor.year)}`).join('; ');
  const placed = input.placed.length === 0 ? 'Nothing placed yet.' : input.placed.map((item) => `${item.label} at ${formatYear(item.year)}, guessed ${formatYear(item.guessYear)}`).join('; ');
  return `Timeline from ${formatYear(Math.round(input.range.start))} to ${formatYear(Math.round(input.range.end))}. Fixed events: ${anchors}. ${placed}`;
}

function renderTicks(range: AxisRange, geometry: AxisGeometry, axisY: number, height: number): string {
  const span = range.end - range.start;
  const step = niceStep(span / 7);
  const first = Math.ceil(range.start / step) * step;
  const ticks: string[] = [];
  let guard = 0;
  const labelY = Math.min(height - 6, axisY + 30);
  for (let year = first; year <= range.end && guard < 40; year += step, guard += 1) {
    const x = yearToX(year, range, geometry);
    if (x < geometry.padding - 1 || x > geometry.width - geometry.padding + 1) continue;
    if (Math.abs(year) < 1e-9) continue;
    ticks.push(
      `<g class="axis__tick" transform="translate(${fmt(x)},${axisY})"><line y1="6" y2="11" /><text y="${fmt(labelY - axisY)}" text-anchor="middle">${text(shortYear(year))}</text></g>`,
    );
  }
  return ticks.join('');
}

export function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exponent = Math.floor(Math.log10(raw));
  const base = 10 ** exponent;
  const fraction = raw / base;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return Math.max(1, Math.round(nice * base));
}

export function shortYear(year: number): string {
  if (Math.abs(year) >= 1_000_000) return `${round1(year / 1_000_000)}M`;
  if (Math.abs(year) >= 10_000) return `${Math.round(year / 100) / 10}k`.replace('.k', 'k');
  if (year < 0) return `${Math.abs(year)} BCE`;
  return String(year);
}

function assertPositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be a positive finite number`);
}

function fmt(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function round1(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export function text(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function attr(value: string): string {
  return text(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
