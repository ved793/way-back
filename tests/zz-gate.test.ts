import { it } from 'vitest';
import raw from '../src/data/events.json';
import { checkDataset } from '../src/data/gate';
it('g', () => {
  const p = checkDataset(raw, { buildDate: '2026-11-27', horizonDays: 0 });
  require('fs').writeFileSync('/tmp/gate.out.txt', p.join('\n'));
});
