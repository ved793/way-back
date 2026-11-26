import { dateKeyOf } from '../core/board';
import { formatYear } from '../core/dates';
import { eraOf } from '../core/dates';
import type { GameSnapshot } from '../core/game';
import { formatScore, GRADE_LABEL, type ShareOutcome } from '../core/score';

export function prettyDate(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function formatGap(years: number): string {
  const rounded = Math.round(years);
  if (rounded >= 1_000_000) {
    const value = Math.round((rounded / 1_000_000) * 10) / 10;
    return `${value} million years`;
  }
  return `${rounded.toLocaleString('en-US')} ${rounded === 1 ? 'year' : 'years'}`;
}

export function eraHint(year: number): string {
  switch (eraOf(year)) {
    case 'ancient': return 'Ancient world';
    case 'medieval': return 'Medieval';
    case 'earlyModern': return 'Early Modern';
    default: return 'Modern';
  }
}

export function gradeBlurb(total: number): string {
  if (total <= 50) return 'you could lecture on this.';
  if (total <= 500) return 'sharper than most.';
  if (total <= 5000) return 'a solid student of time.';
  return 'history is stranger than you think.';
}

export function outcomeLine(outcome: ShareOutcome, newBest: boolean): string {
  if (outcome === 'beat') return 'A new best for today.';
  if (outcome === 'matched') return 'Exactly matched your best for today.';
  if (newBest) return 'A new best for today.';
  return 'Your best for today is still the one to beat.';
}

export function describeRound(snapshot: GameSnapshot): string {
  const reveal = snapshot.reveal;
  if (reveal && snapshot.phase === 'revealed') {
    return `${reveal.event.label} is from ${formatYear(reveal.event.year)}. ${reveal.miss <= 0 ? 'Exact.' : `You were ${formatGap(reveal.miss)} off.`} Press Next event.`;
  }
  const round = snapshot.board.rounds[snapshot.results.length];
  if (!round) return '';
  return `Round ${snapshot.results.length + 1} of ${snapshot.board.rounds.length}. ${round.label}. Place it on the timeline.`;
}

export function describeFinished(snapshot: GameSnapshot): string {
  if (!snapshot.summary) return 'Board complete.';
  return `Board complete. ${formatScore(snapshot.summary.score.totalMiss)}. Grade ${GRADE_LABEL[snapshot.summary.score.grade]}.`;
}

export { dateKeyOf };
