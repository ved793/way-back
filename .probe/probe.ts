import { EVENTS } from '../src/data/events';
import { pickAnchors, GENESIS_MIN_GAP } from '../src/core/genesis';
import { addDays } from '../src/core/board';
let bad = 0, notFound = 0; const gaps: number[] = [];
const start = new Date('2023-01-01T00:00:00Z');
for (let i = 0; i < 1500; i++) {
  const key = addDays(start, i).toISOString().slice(0, 10);
  try { const r = pickAnchors(key, EVENTS); gaps.push(r.gap); if (r.gap < GENESIS_MIN_GAP) bad++; } catch (e) { notFound++; if (notFound < 5) console.log(key, String(e)); }
}
console.log({ bad, notFound, max: Math.max(...gaps), min: Math.min(...gaps) });
