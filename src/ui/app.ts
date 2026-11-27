import type { HistoryEvent } from '../core/types';
import { dateKeyOf, isValidDateKey, ROUND_COUNT } from '../core/board';
import { formatYear } from '../core/dates';
import { UnplayableBoardError, buildDateKey, pickAnchors, pickNeighbours, playableDateKey, trapFor, type Trap } from '../core/genesis';
import { fitSpan, clampWidth, xToYear, type AxisGeometry, type AxisRange } from '../core/scale';
import { formatScore, GRADE_LABEL, shareText, type ShareOutcome } from '../core/score';
import { clearState, loadState, memoryStorage, saveState, type PersistedState } from '../core/storage';
import { PRIVACY_POLICY } from '../core/site';
import { GameStore, type GameSnapshot } from '../core/game';
import { buildBoard } from '../core/board';
import type { AppDeps } from './deps';
import { defaultDeps } from './deps';
import { el, clear } from './dom';
import { renderTimelineSvg, toneForMiss, type AnchorMark, type PlacedMark } from './timeline';
import { describeRound, describeFinished, eraHint, gradeBlurb, outcomeLine, prettyDate, formatGap } from './copy';
import baseCss from './styles/base.css?inline';
import loaderCss from './styles/loader.css?inline';
import appCss from './styles/app.css?inline';
import timelineCss from './styles/timeline.css?inline';
import cardsCss from './styles/cards.css?inline';
import resultsCss from './styles/results.css?inline';

export const STYLE_ID = 'wayback-app-styles';
export const DATE_PARAM_ID = 'wayback-date-param';
export const NAME_INPUT_ID = 'wayback-name';
export const TIMELINE_HEIGHT = 220;
/** Keeps the initial zoom honest: never tighter than this many years end to end. */
export const MIN_INITIAL_SPAN = 40;

export interface AppHandle {
  readonly store: GameStore;
  readonly snapshot: () => GameSnapshot;
  readonly dateKey: string;
  destroy(): void;
}

/**
 * Which board to show. Today by default; `?date=YYYY-MM-DD` replays any day
 * this build can produce, and a bad or out-of-range date falls back to today
 * with a notice rather than a blank screen.
 */
export function resolveDateKey(buildDate: string, now: Date, params: readonly string[]): { dateKey: string; notice: string | null } {
  const today = dateKeyOf(now);
  const requested = params.find((param) => /^\d{4}-\d{2}-\d{2}$/.test(param));
  if (!requested) return { dateKey: today, notice: null };
  if (!isValidDateKey(requested)) return { dateKey: today, notice: `"${requested}" is not a real date. Showing today's board.` };
  if (requested > today) return { dateKey: today, notice: `The board for ${requested} is not out yet. Showing today's.` };
  if (requested < buildDate) return { dateKey: today, notice: `This build has no board for ${requested}. Showing today's.` };
  return { dateKey: requested, notice: null };
}

/**
 * Last resort for an unplayable dataset: the earliest and latest events, so
 * the page still renders a timeline and the notice instead of throwing.
 */
export function pickAnyAnchors(dateKey: string, events: readonly HistoryEvent[]): { anchors: readonly HistoryEvent[]; genesis: HistoryEvent; gap: number } {
  const sorted = events.slice().sort((a, b) => a.year - b.year || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const genesis = sorted[0];
  const companion = sorted[sorted.length - 1];
  if (!genesis || !companion || genesis.id === companion.id) {
    throw new Error(`WAY BACK needs two events to draw a board for ${dateKey}`);
  }
  const anchors = Object.freeze([genesis, companion]);
  return { anchors, genesis, gap: Math.abs(companion.year - genesis.year) };
}

export function injectStyles(doc: Document = document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [baseCss, loaderCss, appCss, timelineCss, cardsCss, resultsCss].join('\n');
  doc.head.append(style);
}

export function mountApp(root: HTMLElement, deps: AppDeps = defaultDeps()): AppHandle {
  injectStyles();
  const storage = deps.storage;
  const byId = new Map(deps.events.map((event) => [event.id, event]));
  const resolved = resolveDateKey(buildDateKey(deps.buildDate), deps.now(), deps.readParams());
  let dateKey = resolved.dateKey;
  let notice = resolved.notice;
  let anchors: ReturnType<typeof pickAnchors>['anchors'];
  let genesis: ReturnType<typeof pickAnchors>['genesis'];
  let gap: number;
  try {
    ({ anchors, genesis, gap } = pickAnchors(dateKey, deps.events));
  } catch (error) {
    // A readable daily board always exists for a shippable dataset; this only
    // fires for a dataset that fails its own build checks. Never a blank page.
    if (!(error instanceof UnplayableBoardError)) throw error;
    try {
      dateKey = playableDateKey(dateKey, deps.events);
      ({ anchors, genesis, gap } = pickAnchors(dateKey, deps.events));
      notice = `Today's board is not playable on this dataset, so here is the newest one that is (${dateKey}).`;
    } catch (fallbackError) {
      if (!(fallbackError instanceof UnplayableBoardError)) throw fallbackError;
      ({ anchors, genesis, gap } = pickAnyAnchors(dateKey, deps.events));
      notice = 'This dataset has no board anyone could read. The timeline is shown only so the page can say so.';
    }
  }
  // Round 1 is measured from the later anchor, the one the axis is zoomed on.
  const anchorPair = [anchors[0] as typeof genesis, anchors[1] as typeof genesis] as const;
  const anchorIds = new Set(anchors.map((anchor) => anchor.id));
  // Anchors are already on the timeline and are never scored, so the rounds
  // come from everyone else. `anchors: 0` is valid: no event is drawn twice.
  const rounds = buildBoard(dateKey, deps.events.filter((event) => !anchorIds.has(event.id)), { anchors: 0, rounds: ROUND_COUNT }).rounds;
  const board = { dateKey, anchors, rounds };
  const store = new GameStore(board, anchorPair[1].year, loadState(storage), storage, dateKey, byId);
  const initialSpan = Math.max(gap * 2.6, MIN_INITIAL_SPAN);

  clear(root);
  const shell = el('div', { class: 'app' });
  const header = el('header', { class: 'masthead' });
  const meta = el('dl', { class: 'masthead__meta' });
  header.append(el('div', { class: 'masthead__row' }, el('h1', { class: 'masthead__title', text: 'WAY BACK' }), el('p', { class: 'masthead__date', text: prettyDate(dateKey) })), meta);

  const boardEl = el('section', { class: 'board', 'aria-label': 'Daily board' });
  const intro = el('p', { class: 'board__intro' });
  const live = el('p', { class: 'sr-only', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const noticeEl = el('p', { class: 'quiet-note', hidden: notice ? undefined : true, text: notice ?? '' });
  const meter = el('div', { class: 'round__meter' });
  const cardSlot = el('div', { class: 'round' });
  const timelineWrap = el('div', {
    class: 'timeline',
    role: 'application',
    'aria-label': 'Timeline. Drag the event here, or use the arrow keys and Enter.',
    tabindex: '0',
    'data-testid': 'timeline',
  });
  const rules = el('p', { class: 'rule', 'aria-live': 'polite' });
  const instrument = el('div', { class: 'instrument' });
  const revealSlot = el('div');
  const trapSlot = el('div');
  const footnote = el('p', {
    class: 'tip',
    text: 'Drag or tap to place the event. Every guess is measured from the fixed event on the timeline.',
  });
  boardEl.append(intro, noticeEl, meter, cardSlot, timelineWrap, rules, instrument, footnote, revealSlot, trapSlot);

  const footer = buildFooter(byId.size);
  const eraseButton = footer.querySelector<HTMLButtonElement>('.js-erase');
  const aboutLink = footer.querySelector<HTMLAnchorElement>('.js-about');
  const paramInput = el('input', { type: 'hidden', id: DATE_PARAM_ID, value: dateKey, readonly: true, 'aria-hidden': 'true', tabindex: '-1' });
  footer.prepend(paramInput);
  shell.append(header, boardEl, live, footer);
  root.append(shell);

  let snapshot = store.dispatch({ type: 'start' });
  let ghost: number | null = null;
  let pointerId: string | null = null;
  let width = clampWidth(timelineWrap.getBoundingClientRect().width || window.innerWidth);
  let disposed = false;
  let noticeText: string | null = notice;

  const geometry = (): AxisGeometry => ({ width, padding: Math.round(Math.min(56, Math.max(28, width / 12))) });

  function currentRange(): AxisRange {
    const placedYears = snapshot.results.map((result) => result.actualYear);
    const span = fitSpan([anchorPair[0].year, ...placedYears], initialSpan);
    const margin = snapshot.results.length === 0 ? 0.75 : 0.3;
    const low = Math.min(anchorPair[0].year, ...placedYears) - span * margin;
    const high = Math.max(anchorPair[0].year, ...placedYears) + span * margin;
    return { start: Math.round(low), end: Math.round(high) };
  }

  function renderMeta(stored: PersistedState, snap: GameSnapshot): void {
    const dailyBest = stored.daily[dateKey];
    const roundNumber = snap.phase === 'finished' ? snap.board.rounds.length : Math.min(snap.results.length + 1, snap.board.rounds.length);
    clear(meta);
    meta.append(
      metaItem('Traveller', stored.name || 'Anonymous'),
      metaItem('Streak', `${stored.streak} day${stored.streak === 1 ? '' : 's'}`),
      metaItem('Best', stored.bestScore === null ? '—' : formatScore(stored.bestScore)),
      metaItem('Today', dailyBest === undefined ? 'unplayed' : formatScore(dailyBest)),
      metaItem('Round', `${roundNumber}/${snap.board.rounds.length}`),
    );
  }

  function renderMeter(index: number, total: number): void {
    clear(meter);
    const list = el('ol', { 'aria-hidden': 'true' });
    for (let step = 0; step < total; step += 1) {
      list.append(el('li', { 'data-state': step + 1 < index ? 'done' : step + 1 === index ? 'current' : 'todo' }));
    }
    meter.append(el('span', { text: `Round ${Math.min(index, total)} of ${total}` }), list);
  }

  function renderCard(event: HistoryEvent | null, index: number, total: number): void {
    clear(cardSlot);
    if (!event) {
      renderMeter(total, total);
      return;
    }
    renderMeter(index, total);
    const card = el(
      'div',
      { class: 'card', 'data-testid': 'event-card' },
      el('span', { class: 'card__index', 'aria-hidden': 'true', text: String(index) }),
      el('p', { class: 'card__label', text: event.label }),
      el('p', { class: 'card__hint', text: `Clue: ${eraHint(event.year)}` }),
      el('p', { class: 'card__drag-note', text: 'Drag me onto the timeline, or tap where it belongs.' }),
    );
    cardSlot.append(card);
    attachCardDrag(card);
  }

  function placedMarks(): PlacedMark[] {
    return snapshot.results.flatMap((result) => {
      const event = byId.get(result.eventId);
      if (!event) return [];
      return [{ id: event.id, year: event.year, guessYear: result.guessYear, label: event.label, miss: result.miss, tone: toneForMiss(result.miss) }];
    });
  }

  function neighbourMarks(range: AxisRange): AnchorMark[] {
    const placedYears = snapshot.results.map((result) => result.actualYear);
    const anchorYears = snapshot.board.anchors.map((anchor) => anchor.year);
    const picked = pickNeighbours(placedYears, anchorYears, deps.events);
    return [picked.before, picked.after]
      .filter((event): event is HistoryEvent => event !== null)
      .map((event) => ({ id: event.id, year: event.year, label: event.label }))
      .filter((event) => event.year > range.start && event.year < range.end);
  }

  function renderTimeline(): void {
    const range = currentRange();
    const geo = geometry();
    const anchors: AnchorMark[] = snapshot.board.anchors.map((anchor) => ({ id: anchor.id, year: anchor.year, label: anchor.label }));
    timelineWrap.innerHTML = renderTimelineSvg({
      width: geo.width,
      height: TIMELINE_HEIGHT,
      geometry: geo,
      range,
      anchors,
      placed: placedMarks(),
      neighbours: neighbourMarks(range),
      ghost: ghost === null ? null : { year: ghost },
    });
    timelineWrap.classList.toggle('timeline--locked', snapshot.phase !== 'playing');
    timelineWrap.dataset.phase = snapshot.phase;
  }

  function renderRules(): void {
    if (ghost !== null && snapshot.phase === 'playing') {
      rules.dataset.active = 'true';
      rules.textContent = `Placing here: ${formatYear(Math.round(ghost))}.`;
      return;
    }
    const placed = placedMarks();
    if (placed.length >= 2) {
      const first = placed[0] as PlacedMark;
      const last = placed[placed.length - 1] as PlacedMark;
      if (first.year !== last.year) {
        rules.dataset.active = 'true';
        const order = first.year < last.year ? 'earlier' : 'later';
        rules.textContent = `From the timeline: ${order} event is ${formatGap(Math.abs(last.year - first.year))} ${order === 'earlier' ? 'before' : 'after'} the other.`;
        return;
      }
    }
    rules.dataset.active = 'false';
    rules.textContent = '';
  }

  function renderInstrument(): void {
    clear(instrument);
    if (snapshot.phase === 'playing') {
      const place = el('button', { class: 'btn', type: 'button', disabled: ghost === null, text: 'Place here' });
      place.addEventListener('click', () => commitGuess());
      instrument.append(place);
      return;
    }
    if (snapshot.phase === 'revealed') {
      const next = el('button', { class: 'btn', type: 'button', text: snapshot.results.length + 1 >= snapshot.board.rounds.length ? 'See my score' : 'Next event' });
      next.addEventListener('click', () => {
        store.dispatch({ type: 'advance' });
        ghost = null;
        render();
        focusTimeline();
      });
      instrument.append(next);
    } else if (snapshot.phase === 'finished') {
      // The last reveal is the score: without an action here the player is
      // stuck on the final card with no way back in.
      const again = el('button', { class: 'btn', type: 'button', text: 'Play again' });
      again.addEventListener('click', () => {
        store.dispatch({ type: 'reset' });
        ghost = null;
        render();
        focusTimeline();
      });
      instrument.append(again);
    }
  }

  function renderReveal(): void {
    clear(revealSlot);
    const reveal = snapshot.reveal;
    if (!reveal || snapshot.phase === 'idle' || snapshot.phase === 'playing') return;
    const block = el('div', { class: 'reveal', tabindex: '-1', 'data-testid': 'reveal' });
    const headline = el('h2', { class: 'reveal__headline' });
    if (reveal.miss <= 0) {
      headline.append(el('span', { class: 'exact', text: 'Exact. ' }), document.createTextNode(`${reveal.event.label} — ${formatYear(reveal.event.year)}.`));
    } else {
      headline.append(
        el('span', { class: 'miss', text: `${formatGap(reveal.miss)} off. ` }),
        document.createTextNode(`${reveal.event.label} — ${formatYear(reveal.event.year)}.`),
      );
    }
    block.append(headline);
    if (reveal.previousEvent && reveal.previousYear !== null) {
      const gap = Math.abs(reveal.previousYear - reveal.event.year);
      const order = reveal.event.year < reveal.previousYear ? 'before' : 'after';
      block.append(el('p', { class: 'reveal__detail', text: `That is ${formatGap(gap)} ${order} ${reveal.previousEvent.label}.` }));
    } else {
      const gap = Math.abs(anchorPair[1].year - reveal.event.year);
      const order = reveal.event.year < anchorPair[1].year ? 'before' : 'after';
      block.append(el('p', { class: 'reveal__detail', text: `That is ${formatGap(gap)} ${order} your anchor, ${anchorPair[1].label}.` }));
    }
    if (reveal.event.note) block.append(el('p', { class: 'reveal__detail', text: reveal.event.note }));
    block.append(
      el('p', { class: 'reveal__source' }, document.createTextNode('Source: '), el('a', { href: reveal.event.source, rel: 'noopener noreferrer external', target: '_blank', text: 'citation' })),
    );
    revealSlot.append(block);
    if (snapshot.phase === 'finished') revealSlot.append(renderFinished());
  }

  function renderTrap(): void {
    clear(trapSlot);
    const reveal = snapshot.reveal;
    if (!reveal) return;
    const trap: Trap | null = trapFor(reveal.event.id, byId);
    if (!trap) return;
    trapSlot.append(
      el(
        'aside',
        { class: 'trap', 'data-testid': 'trap' },
        el('strong', { text: 'Fact: ' }),
        document.createTextNode(trap.title),
        el('span', { class: 'trap__figure', text: `${trap.a.label} (${formatYear(trap.a.year)}) → ${trap.b.label} (${formatYear(trap.b.year)}): ${formatGap(trap.gapYears)}.` }),
      ),
    );
  }

  function renderFinished(): HTMLElement {
    const summary = snapshot.summary;
    if (!summary) return el('div');
    const score = summary.score;
    const block = el('section', { class: 'finished', 'aria-label': 'Your result' });
    block.append(el('h2', { class: 'finished__title', text: `WAY BACK · ${dateKey}` }));
    block.append(
      el('p', { class: 'finished__score' }, el('span', { text: formatScore(score.totalMiss).replace(' years off', '') }), el('small', { text: 'years off' })),
      el('p', { class: 'finished__grade', text: `${GRADE_LABEL[score.grade]} — ${gradeBlurb(score.totalMiss)}` }),
    );
    const stats = el('dl', { class: 'finished__stats' });
    stats.append(
      stat('This run', formatScore(score.totalMiss)),
      stat('Streak', `${summary.streak.current} day${summary.streak.current === 1 ? '' : 's'}`),
      stat('Best streak', `${summary.streak.best} day${summary.streak.best === 1 ? '' : 's'}`),
      stat('Best score', summary.bestScore === null ? '—' : formatScore(summary.bestScore)),
    );
    block.append(stats);
    block.append(renderTable(score.rounds));
    if (summary.outcome) block.append(el('p', { class: 'quiet-note', text: outcomeLine(summary.outcome, summary.newBest) }));
    const share = shareText(dateKey, score, summary.outcome);
    block.append(el('pre', { class: 'finished__share', 'data-testid': 'share-text', text: share }));
    const actions = el('div', { class: 'finished__actions' });
    const shareStatus = el('p', { class: 'quiet-note' });
    const copyButton = el('button', { class: 'btn', type: 'button', text: 'Copy result' });
    copyButton.addEventListener('click', () => {
      void deps.copy(share).then((ok) => {
        shareStatus.textContent = ok ? 'Copied. Paste it anywhere.' : 'Could not copy automatically — select the text above.';
        live.textContent = shareStatus.textContent;
      });
    });
    const again = el('button', { class: 'btn btn--ghost', type: 'button', text: 'Play again' });
    again.addEventListener('click', () => {
      store.dispatch({ type: 'reset' });
      ghost = null;
      render();
      focusTimeline();
    });
    const rename = el('button', { class: 'btn btn--ghost', type: 'button', text: 'Change name' });
    rename.addEventListener('click', () => openNameDialog(rename));
    actions.append(copyButton, again, rename);
    block.append(actions, shareStatus);
    return block;
  }

  function renderTable(roundsScored: readonly { eventId: string; guessYear: number; actualYear: number; miss: number }[]): HTMLElement {
    const table = el('table', { class: 'finished__table' });
    const thead = el('thead');
    const headRow = el('tr');
    for (const heading of ['Event', 'Real year', 'You said', 'Off by']) headRow.append(el('th', { scope: 'col', text: heading }));
    thead.append(headRow);
    const tbody = el('tbody');
    for (const round of roundsScored) {
      const event = byId.get(round.eventId);
      const tone = round.miss <= 0 ? 'close' : round.miss <= 300 ? 'close' : 'wild';
      tbody.append(
        el(
          'tr',
          {},
          el('td', { text: event ? event.label : round.eventId }),
          el('td', { class: 'num', text: formatYear(round.actualYear) }),
          el('td', { class: 'num', text: formatYear(round.guessYear) }),
          el('td', { class: `num ${tone}`, text: round.miss === 0 ? 'exact' : formatGap(round.miss) }),
        ),
      );
    }
    table.append(thead, tbody);
    return table;
  }

  function render(): void {
    snapshot = store.snapshot();
    renderMeta(loadState(storage), snapshot);
    const current = snapshot.board.rounds[snapshot.results.length] ?? null;
    intro.replaceChildren(
      el('strong', { text: snapshot.phase === 'finished' ? 'Board complete. ' : "Today's board. " }),
      document.createTextNode(
        snapshot.phase === 'finished'
          ? 'Five real events placed. Here is how close you were.'
          : 'Place each real event on the timeline. Your score is the total number of years you were off — lower is better.',
      ),
    );
    noticeEl.hidden = !noticeText;
    noticeEl.textContent = noticeText ?? '';
    renderCard(current, snapshot.results.length + 1, snapshot.board.rounds.length);
    renderTimeline();
    renderRules();
    renderInstrument();
    renderReveal();
    renderTrap();
    live.textContent = snapshot.phase === 'finished' ? describeFinished(snapshot) : describeRound(snapshot);
  }

  function commitGuess(): void {
    if (ghost === null || snapshot.phase !== 'playing') return;
    store.dispatch({ type: 'place', offset: Math.round(ghost - anchorPair[1].year) });
    ghost = null;
    render();
    const reveal = revealSlot.querySelector<HTMLElement>('.reveal');
    reveal?.focus({ preventScroll: true });
  }

  function updateGhost(clientX: number): void {
    const box = timelineWrap.getBoundingClientRect();
    ghost = Math.round(xToYear(clientX - box.left, currentRange(), geometry()));
    renderTimeline();
    renderRules();
    renderInstrument();
  }

  function attachCardDrag(card: HTMLElement): void {
    card.addEventListener('pointerdown', (event) => {
      if (snapshot.phase !== 'playing') return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      card.classList.add('card--dragging');
      capturePointer(card, event.pointerId);
      card.dataset.dragId = String(event.pointerId);
      card.dataset.startX = String(event.clientX);
      updateGhost(event.clientX);
    });
    card.addEventListener('pointermove', (event) => {
      if (card.dataset.dragId !== String(event.pointerId)) return;
      updateGhost(event.clientX);
    });
    const end = (event: PointerEvent): void => {
      if (card.dataset.dragId !== String(event.pointerId)) return;
      delete card.dataset.dragId;
      const startX = Number(card.dataset.startX);
      delete card.dataset.startX;
      card.classList.remove('card--dragging');
      if (event.type === 'pointercancel') {
        ghost = null;
        renderTimeline();
        renderRules();
        renderInstrument();
        return;
      }
      if (Math.abs(event.clientX - startX) > 4 && ghost !== null) commitGuess();
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', end);
  }

  timelineWrap.addEventListener('pointerdown', (event) => {
    if (snapshot.phase !== 'playing') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    capturePointer(timelineWrap, event.pointerId);
    pointerId = String(event.pointerId);
    updateGhost(event.clientX);
  });
  timelineWrap.addEventListener('pointermove', (event) => {
    if (pointerId !== String(event.pointerId) || snapshot.phase !== 'playing') return;
    updateGhost(event.clientX);
  });
  timelineWrap.addEventListener('pointerup', (event) => {
    if (pointerId !== String(event.pointerId)) return;
    pointerId = null;
    if (snapshot.phase === 'playing') commitGuess();
  });
  timelineWrap.addEventListener('pointercancel', () => {
    pointerId = null;
    ghost = null;
    renderTimeline();
    renderRules();
    renderInstrument();
  });

  timelineWrap.addEventListener('keydown', (event) => {
    if (snapshot.phase !== 'playing') return;
    const span = Math.max(1, currentRange().end - currentRange().start);
    const coarse = Math.max(1, Math.round(span / 40));
    const fine = Math.max(1, Math.round(span / 400));
    const bump = (delta: number): void => {
      event.preventDefault();
      ghost = Math.round((ghost ?? anchorPair[1].year) + delta);
      renderTimeline();
      renderRules();
      renderInstrument();
    };
    switch (event.key) {
      case 'ArrowLeft': bump(-coarse); break;
      case 'ArrowRight': bump(coarse); break;
      case 'ArrowUp': bump(fine); break;
      case 'ArrowDown': bump(-fine); break;
      case 'Enter':
      case ' ':
        if (ghost !== null) {
          event.preventDefault();
          commitGuess();
        }
        break;
      case 'Escape':
        ghost = null;
        renderTimeline();
        renderRules();
        renderInstrument();
        break;
      default:
        break;
    }
  });

  /**
   * Capture the pointer so a drag survives leaving the element. Browsers throw
   * NotFoundError on a synthetic pointerId, on a pointer that is already gone,
   * and NotSupportedError when there is no active pointer — none of which
   * should break a drag or a tap.
   */
  function capturePointer(target: Element, pointerId: number): void {
    if (!Number.isInteger(pointerId)) return;
    try {
      target.setPointerCapture?.(pointerId);
    } catch {
      /* the drag still tracks through node-level pointermove events */
    }
  }

  function focusTimeline(): void {
    timelineWrap.focus({ preventScroll: true });
  }

  function openNameDialog(trigger: HTMLElement): void {
    if (document.querySelector('dialog[data-testid="name-dialog"]')) return;
    const dialog = el('dialog', { class: 'dialog', 'data-testid': 'name-dialog', 'aria-labelledby': 'wayback-name-title' });
    const current = loadState(storage);
    const nameInput = el('input', { id: NAME_INPUT_ID, name: 'name', type: 'text', maxlength: '18', autocomplete: 'off', spellcheck: 'false', value: current.name, 'aria-describedby': 'wayback-name-hint' });
    const submit = el('button', { class: 'btn', type: 'submit', text: 'Save' });
    const skip = el('button', { class: 'btn btn--ghost', type: 'button', text: current.name ? 'Cancel' : 'Stay anonymous' });
    const form = el(
      'form',
      { method: 'dialog', class: 'dialog__paper' },
      el('h2', { id: 'wayback-name-title', text: 'What should the logbook call you?' }),
      el('p', { text: 'A display name you choose. It is saved on this device only and never sent anywhere. No email, no password, no account.' }),
      el('div', { class: 'field' }, el('label', { for: NAME_INPUT_ID, text: 'Display name' }), nameInput),
      el('p', { class: 'field__hint', id: 'wayback-name-hint', text: 'Up to 18 characters. Skip and you stay anonymous.' }),
      el('div', { class: 'dialog__actions' }, skip, submit),
    );
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    });
    skip.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const saved = store.setName(nameInput.value);
      dialog.close();
      render();
      live.textContent = saved ? `Saved as ${saved}.` : 'Playing anonymously.';
    });
    dialog.showModal();
    nameInput.focus();
    nameInput.select();
  }

  eraseButton?.addEventListener('click', () => {
    clearState(storage);
    noticeText = 'Local data erased: name, streak, best score and today\'s saved results are gone.';
    store.dispatch({ type: 'reset' });
    ghost = null;
    render();
    live.textContent = noticeText;
  });
  aboutLink?.addEventListener('click', (event) => {
    event.preventDefault();
    openAboutDialog();
  });

  function openAboutDialog(): void {
    if (document.querySelector('dialog[data-testid="about-dialog"]')) return;
    const current = loadState(storage);
    const dialog = el('dialog', { class: 'dialog', 'data-testid': 'about-dialog', 'aria-labelledby': 'wayback-about-title' });
    const nameValue = el('span', { text: current.name || 'Anonymous' });
    const close = el('button', { class: 'btn', type: 'button', text: 'Close' });
    const rename = el('button', { class: 'btn btn--ghost', type: 'button', text: 'Change name' });
    const dailyCount = Object.keys(current.daily).length;
    const paper = el(
      'div',
      { class: 'dialog__paper' },
      el('h2', { id: 'wayback-about-title', text: 'The logbook' }),
      el('p', {}, document.createTextNode('You are playing as '), nameValue, document.createTextNode('.')),
      el('p', { text: `Streak ${current.streak} · best streak ${current.bestStreak} · best score ${current.bestScore === null ? '—' : formatScore(current.bestScore)} · ${dailyCount} saved day${dailyCount === 1 ? '' : 's'}.` }),
      el('p', { text: `This build holds ${byId.size} events, each with a citation link. Today's board is seeded from ${dateKey}, so everyone sees the same five events.` }),
      ...PRIVACY_POLICY.map((line) => el('p', { text: line })),
      el('div', { class: 'dialog__actions' }, rename, close),
    );
    dialog.append(paper);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    close.addEventListener('click', () => dialog.close());
    rename.addEventListener('click', () => {
      dialog.close();
      openNameDialog(aboutLink ?? timelineWrap);
    });
    dialog.showModal();
    close.focus();
  }

  let resizeFrame = 0;
  const resize = (): void => {
    if (resizeFrame) return;
    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = 0;
      if (disposed) return;
      const measured = clampWidth(timelineWrap.clientWidth || timelineWrap.getBoundingClientRect().width || window.innerWidth);
      if (measured === width) return;
      width = measured;
      renderTimeline();
    });
  };
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null;
  observer?.observe(timelineWrap);
  window.addEventListener('resize', resize, { passive: true });

  render();
  const measured = clampWidth(timelineWrap.getBoundingClientRect().width || window.innerWidth);
  if (measured !== width) {
    width = measured;
    renderTimeline();
  }

  let nameTimer = 0;
  if (!loadState(storage).name) {
    nameTimer = window.setTimeout(() => {
      if (!disposed && !document.querySelector('dialog[open]')) openNameDialog(document.querySelector<HTMLElement>('.masthead__title') ?? timelineWrap);
    }, 500);
  }

  // A read-only handle for the browser smoke test (scripts/browser-check.mjs)
  // and for anyone debugging a live game. It holds no data of its own.
  Object.defineProperty(window, '__wayback', {
    value: Object.freeze({ dateKey, snapshot: () => store.snapshot() }),
    configurable: true,
  });

  return {
    store,
    snapshot: () => store.snapshot(),
    dateKey,
    destroy: () => {
      disposed = true;
      window.clearTimeout(nameTimer);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      if (resizeFrame) window.cancelAnimationFrame(resizeFrame);
    },
  };
}

function buildFooter(eventCount: number): HTMLElement {
  const footer = el('footer', { class: 'footer' });
  const left = el(
    'div',
    { class: 'factory' },
    el('span', { text: `WAY BACK · ${eventCount} cited events · seeded daily` }),
    el('span', { text: 'No account. No cookies. No analytics. Your name and scores live only in this browser.' }),
  );
  const right = el(
    'div',
    { class: 'factory' },
    el('button', { class: 'linkish js-about', type: 'button', text: 'About & privacy' }),
    el('button', { class: 'linkish js-erase', type: 'button', text: 'Erase my local data' }),
  );
  footer.append(left, right);
  return footer;
}

function metaItem(label: string, value: string): HTMLElement {
  return el('div', {}, el('dt', { text: label }), el('dd', { text: value }));
}

function stat(label: string, value: string): HTMLElement {
  return el('div', {}, el('dt', { text: label }), el('dd', { text: value }));
}

export { saveState, memoryStorage, type ShareOutcome };
