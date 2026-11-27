import { it } from 'vitest';
import { GameStore } from '../src/core/game';
import { emptyState, memoryStorage } from '../src/core/storage';
const ev = (id: string, year: number) => ({ id, year, label: id, source: 'https://en.wikipedia.org/wiki/X' });
const years = [1100, 2000, 900, 1969, 1500];
const board = { dateKey: '2026-11-27', anchors: [ev('anchor', 1000)], rounds: years.map((y, i) => ev(`r${i}`, y)) };
const byId = new Map([...board.anchors, ...board.rounds].map((e) => [e.id, e]));
it('p', () => {
  const g = new GameStore(board as any, 1000, emptyState(), memoryStorage(), '2026-11-27', byId as any);
  g.dispatch({ type: 'start' });
  const log: any[] = [];
  let placed = 0;
  while (placed < years.length) {
    const phase = g.snapshot().phase;
    if (phase === 'revealed') g.dispatch({ type: 'advance' });
    const round = board.rounds[placed]!;
    log.push([placed, phase, 'place', round.id, round.year - 1000]);
    const s = g.dispatch({ type: 'place', offset: round.year - 1000 });
    log.push(['after', s.phase, s.results.map(r => r.eventId + ':' + r.miss), s.reveal?.event.id]);
    placed += 1;
  }
  require('fs').writeFileSync('/tmp/probe.out.json', JSON.stringify(log));
});
