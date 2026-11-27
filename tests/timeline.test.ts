import { describe, expect, it } from 'vitest';
import {
  BASE_PAD_FRACTION,
  FALLBACK_WIDTH,
  MAX_SPAN,
  MAX_WIDTH,
  MIN_SPAN,
  MIN_WIDTH,
  axisRange,
  clampSpan,
  clampWidth,
  fitSpan,
  neighbourOffsets,
  xToYear,
  yearToX,
} from '../src/core/scale';
import { LABEL_ROWS, assignLabelRows, estimateTextWidth, readableYears } from '../src/core/labels';
import { attr, niceStep, renderTimelineSvg, shortYear, text, toneForMiss } from '../src/ui/timeline';

const geometry = { width: 400, padding: 40 };

describe('axis geometry', () => {
  it('clamps a nonsense width to a playable one', () => {
    expect(clampWidth(undefined)).toBe(FALLBACK_WIDTH);
    expect(clampWidth(Number.NaN)).toBe(FALLBACK_WIDTH);
    expect(clampWidth(0)).toBe(MIN_WIDTH);
    expect(clampWidth(10 ** 6)).toBe(MAX_WIDTH);
    expect(clampWidth(399.6)).toBe(400);
  });

  it('clamps the span and keeps its sign', () => {
    expect(clampSpan(1)).toBe(MIN_SPAN);
    expect(clampSpan(10 ** 12)).toBe(MAX_SPAN);
    expect(clampSpan(-50)).toBe(-50);
    expect(clampSpan(Number.NaN)).toBe(MIN_SPAN * 2);
  });

  it('maps years to pixels and back, clamped to the drawn axis', () => {
    const range = { start: 1000, end: 2000 };
    expect(yearToX(1000, range, geometry)).toBe(40);
    expect(yearToX(2000, range, geometry)).toBe(360);
    expect(yearToX(1500, range, geometry)).toBe(200);
    expect(Math.round(xToYear(200, range, geometry))).toBe(1500);
    expect(xToYear(-500, range, geometry)).toBe(1000);
    expect(xToYear(5000, range, geometry)).toBe(2000);
  });

  it('keeps the anchor well inside the axis', () => {
    const range = axisRange(1000, []);
    expect(range.start).toBeLessThan(1000);
    expect(range.end).toBeGreaterThan(1000);
    expect(range.start).toBe(Math.floor(1000 - MIN_SPAN * BASE_PAD_FRACTION));
  });

  it('grows to include everything placed', () => {
    const range = axisRange(1000, [1500, 900]);
    expect(range.start).toBeLessThan(900);
    expect(range.end).toBeGreaterThan(1500);
  });

  it('rejects a non-finite anchor or a silly pad fraction', () => {
    expect(() => axisRange(Number.NaN, [])).toThrow(RangeError);
    expect(() => axisRange(1000, [], 0)).toThrow(RangeError);
    expect(() => axisRange(1000, [], 6)).toThrow(RangeError);
  });

  it('fits a zoom that grows with the spread and never below the initial', () => {
    expect(fitSpan([], 100)).toBe(100);
    expect(fitSpan([1000, 1100], 100)).toBe(130);
    expect(fitSpan([1000, 5000], 100)).toBe(5200);
    expect(() => fitSpan([], 0)).toThrow(RangeError);
  });

  it('hides a neighbour that would sit on top of a marker', () => {
    const offsets = neighbourOffsets(1000, [1100], [1005, 1200, 900]);
    expect(Number.isNaN(offsets[0])).toBe(true);
    expect(offsets[1]).toBe(200);
    expect(offsets[2]).toBe(-100);
  });
});

describe('labels', () => {
  it('never moves a marker, only stacks its label', () => {
    const placed = assignLabelRows([{ id: 'a', x: 100, width: 40 }, { id: 'b', x: 105, width: 40 }], 14);
    expect(placed.get('a')?.x).toBe(100);
    expect(placed.get('b')?.x).toBe(105);
    expect(placed.get('b')?.y).not.toBe(placed.get('a')?.y);
  });

  it('falls back to the last row rather than dropping a label', () => {
    const items = Array.from({ length: LABEL_ROWS + 3 }, (_, index) => ({ id: `l${index}`, x: 100 + index * 0.1, width: 200 }));
    const placed = assignLabelRows(items, 14);
    expect(placed.size).toBe(items.length);
    expect(Math.min(...[...placed.values()].map((box) => box.y))).toBe(-(LABEL_ROWS - 1) * 14);
  });

  it('handles an empty list and a nonsense row height', () => {
    expect(assignLabelRows([], 14).size).toBe(0);
    expect(() => assignLabelRows([], 0)).toThrow(RangeError);
  });

  it('estimates readable widths that scale with the text', () => {
    expect(estimateTextWidth('')).toBe(0);
    expect(estimateTextWidth('MMMMM')).toBeGreaterThan(estimateTextWidth('iiiii'));
    expect(estimateTextWidth('abc', 22)).toBeGreaterThan(estimateTextWidth('abc'));
  });

  it('prints years the way a timeline label would', () => {
    expect(readableYears(-30)).toBe('30 BCE');
    expect(readableYears(1066)).toBe('1066');
  });
});

describe('timeline SVG', () => {
  const input = {
    width: 400,
    height: 220,
    geometry,
    range: { start: 900, end: 2100 },
    anchors: [{ id: 'a', year: 1000, label: 'Anchor' }],
    placed: [{ id: 'p', year: 1500, guessYear: 1600, label: 'Placed', miss: 100, tone: 'close' as const }],
    neighbours: [{ id: 'n', year: 1900, label: 'Later' }],
    ghost: { year: 1200 },
  };

  it('renders one SVG with the anchor, the placed event, its guess and the ghost', () => {
    const svg = renderTimelineSvg(input);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect((svg.match(/<svg/g) ?? []).length).toBe(1);
    expect(svg).toContain('axis__anchor');
    expect(svg).toContain('axis__placed--close');
    expect(svg).toContain('axis__guess');
    expect(svg).toContain('axis__ghost');
    expect(svg).toContain('axis__neighbour');
    expect(svg).toContain('you: 1600');
  });

  it('escapes labels instead of injecting markup', () => {
    const svg = renderTimelineSvg({ ...input, anchors: [{ id: 'a', year: 1000, label: '<script>"x"&</script>' }] });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });

  it('handles an empty board and rejects a zero size', () => {
    const empty = renderTimelineSvg({ ...input, placed: [], neighbours: [], ghost: null, anchors: [] });
    expect(empty).toContain('Nothing placed yet.');
    expect(() => renderTimelineSvg({ ...input, width: 0 })).toThrow(RangeError);
  });

  it('describes itself for screen readers', () => {
    expect(renderTimelineSvg(input)).toContain('Fixed events: Anchor, 1000');
  });

  it('picks readable tick steps and short year labels', () => {
    expect(niceStep(0)).toBe(1);
    expect(niceStep(3)).toBe(5);
    expect(niceStep(120)).toBe(200);
    expect(shortYear(-30)).toBe('30 BCE');
    expect(shortYear(1066)).toBe('1066');
    expect(shortYear(1_500_000)).toBe('1.5M');
    expect(shortYear(12_345)).toBe('12.3k');
  });

  it('tones a miss by magnitude and escapes text/attributes', () => {
    expect(toneForMiss(0)).toBe('correct');
    expect(toneForMiss(25)).toBe('close');
    expect(toneForMiss(300)).toBe('far');
    expect(toneForMiss(301)).toBe('wild');
    expect(text('a<b>&c')).toBe('a&lt;b&gt;&amp;c');
    expect(attr('say "hi" & \'bye\'')).toBe('say &quot;hi&quot; &amp; &#39;bye&#39;');
  });
});
