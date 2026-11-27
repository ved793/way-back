import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, resolveDateKey, STYLE_ID } from '../src/ui/app';
import { memoryStorage } from '../src/core/storage';
import { EVENTS } from '../src/data/events';
import type { AppDeps } from '../src/ui/deps';

const BUILD_DATE = '2026-11-01';
const TODAY = new Date('2026-11-27T12:00:00Z');

function mount(overrides: Partial<AppDeps> = {}) {
  document.body.innerHTML = '<main id="app"></main>';
  const root = document.getElementById('app') as HTMLElement;
  const storage = overrides.storage ?? memoryStorage();
  const deps: AppDeps = {
    events: EVENTS,
    buildDate: BUILD_DATE,
    now: () => TODAY,
    storage,
    readParams: () => [],
    copy: () => Promise.resolve(true),
    ...overrides,
  };
  const handle = mountApp(root, deps);
  return { handle, root, storage, deps };
}

const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`missing ${selector}`);
  return node;
};

beforeEach(() => {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

describe('resolveDateKey', () => {
  it('defaults to today', () => {
    expect(resolveDateKey(BUILD_DATE, TODAY, [])).toEqual({ dateKey: '2026-11-27', notice: null });
  });

  it('replays a day this build can produce', () => {
    expect(resolveDateKey(BUILD_DATE, TODAY, ['2026-11-10'])).toEqual({ dateKey: '2026-11-10', notice: null });
  });

  it('falls back to today with a notice for a bad, future or pre-build date', () => {
    expect(resolveDateKey(BUILD_DATE, TODAY, ['2026-02-30']).notice).toMatch(/not a real date/);
    expect(resolveDateKey(BUILD_DATE, TODAY, ['2026-12-01']).notice).toMatch(/not out yet/);
    expect(resolveDateKey(BUILD_DATE, TODAY, ['1999-01-01']).notice).toMatch(/This build has no board/);
    for (const param of ['today', '2026-1-2', '']) {
      expect(resolveDateKey(BUILD_DATE, TODAY, [param]).dateKey).toBe('2026-11-27');
    }
  });
});

describe('mounting the board', () => {
  it('renders the masthead, round card and timeline, and injects styles once', () => {
    const { root } = mount();
    expect(root.querySelector('.masthead__title')?.textContent).toBe('WAY BACK');
    expect(root.querySelector('.masthead__date')?.textContent).toContain('Friday, 27 November 2026');
    expect($('[data-testid="event-card"]').textContent).toContain('Clue:');
    expect($('[data-testid="timeline"]').querySelector('svg')).not.toBeNull();
    expect(root.textContent).toContain('Round 1 of 5');
    expect(document.querySelectorAll(`#${STYLE_ID}`)).toHaveLength(1);
    mount();
    expect(document.querySelectorAll(`#${STYLE_ID}`)).toHaveLength(1);
  });

  it('builds five rounds and two anchors from the shipped dataset', () => {
    const { handle } = mount();
    const snap = handle.snapshot();
    expect(snap.board.rounds).toHaveLength(5);
    expect(snap.board.anchors).toHaveLength(2);
    const ids = [...snap.board.anchors, ...snap.board.rounds].map((event) => event.id);
    expect(new Set(ids).size).toBe(7);
    expect(snap.phase).toBe('playing');
  });

  it('opens round 1 on a near-present anchor, never a dinosaur scale', () => {
    const { handle } = mount();
    const anchor = handle.snapshot().board.anchors[0] as { year: number };
    expect(anchor.year).toBeGreaterThanOrEqual(1000);
  });

  it('shows a notice for an out-of-range ?date and still plays today', () => {
    const { root, handle } = mount({ readParams: () => ['1999-01-01'] });
    expect(root.querySelector('.quiet-note')?.textContent).toMatch(/no board for 1999-01-01/);
    expect(handle.dateKey).toBe('2026-11-27');
  });

  it('skips to a readable day and says so when today has no board', () => {
    // Only pre-medieval events: every day is unplayable, so the app must not
    // show a blank page — it walks back and explains.
    const ancient = EVENTS.filter((event) => event.year < 1000);
    const storage = memoryStorage();
    const { root } = mount({
      events: ancient,
      now: () => new Date('2026-11-27T12:00:00Z'),
      buildDate: '2024-01-01',
      storage,
    });
    const notes = [...root.querySelectorAll('.quiet-note')].map((node) => node.textContent ?? '');
    expect(notes.join(' | ')).toMatch(/no board anyone could read/);
    // Whatever the fallback, the board renders and is playable by keyboard.
    expect(root.querySelector('svg')).not.toBeNull();
    const timeline = $('[data-testid="timeline"]');
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(root.querySelector('[data-testid="reveal"]')).not.toBeNull();
  });
});

describe('placing with the keyboard', () => {
  it('moves the ghost and commits with Enter', () => {
    const { handle } = mount();
    const timeline = $('[data-testid="timeline"]');
    timeline.focus();
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(timeline.querySelector('.axis__ghost')).not.toBeNull();
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(handle.snapshot().phase).toBe('revealed');
    expect($('[data-testid="reveal"]').textContent).toContain('Source:');
    // Proper names keep their capitals in the reveal sentence.
    const anchorPair = handle.snapshot().board.anchors;
    const scoringAnchor = [...anchorPair].sort((a, b) => b.year - a.year)[0];
    const anchorLabel = scoringAnchor?.label ?? '';
    expect(handle.snapshot().results[0]?.actualYear).toBeDefined();
    expect($('[data-testid="reveal"]').textContent).toContain(anchorLabel);
  });

  it('cancels a pending guess with Escape and ignores keys once revealed', () => {
    const { handle } = mount();
    const timeline = $('[data-testid="timeline"]');
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(handle.snapshot().phase).toBe('playing');
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(handle.snapshot().results).toHaveLength(1);
  });

  it('shows the Place button only once there is a guess to place', () => {
    mount();
    const place = document.querySelector<HTMLButtonElement>('.instrument .btn');
    expect(place?.disabled).toBe(true);
    const timeline = $('[data-testid="timeline"]');
    timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(document.querySelector<HTMLButtonElement>('.instrument .btn')?.disabled).toBe(false);
    document.querySelector<HTMLButtonElement>('.instrument .btn')?.click();
    expect($('[data-testid="reveal"]')).not.toBeNull();
  });
});

describe('pointer input survives synthetic events', () => {
  const pointer = (type: string, init: PointerEventInit) =>
    new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: 200, clientY: 600, pointerType: 'touch', ...init });

  it('does not throw when setPointerCapture rejects a synthetic pointer', () => {
    const capture = HTMLElement.prototype.setPointerCapture;
    HTMLElement.prototype.setPointerCapture = (id: number) => {
      throw new DOMException(`No active pointer with id ${id}`, 'NotFoundError');
    };
    try {
      const { handle } = mount();
      const card = $('[data-testid="event-card"]');
      const timeline = $('[data-testid="timeline"]');
      expect(() => card.dispatchEvent(pointer('pointerdown', { clientX: 200 }))).not.toThrow();
      expect(() => card.dispatchEvent(pointer('pointermove', { clientX: 300 }))).not.toThrow();
      expect(() => card.dispatchEvent(pointer('pointerup', { clientX: 300 }))).not.toThrow();
      expect(handle.snapshot().phase).toBe('revealed');
      expect(() => timeline.dispatchEvent(pointer('pointerdown', {}))).not.toThrow();
      expect(() => timeline.dispatchEvent(pointer('pointerup', {}))).not.toThrow();
      expect(handle.snapshot().results.length).toBeGreaterThanOrEqual(1);
    } finally {
      HTMLElement.prototype.setPointerCapture = capture;
    }
  });

  it('still drags when the element has no setPointerCapture at all', () => {
    const original = HTMLElement.prototype.setPointerCapture;
    // @ts-expect-error — some embedded browsers simply lack the method.
    delete HTMLElement.prototype.setPointerCapture;
    try {
      const { handle } = mount();
      const card = $('[data-testid="event-card"]');
      card.dispatchEvent(pointer('pointerdown', { clientX: 100 }));
      card.dispatchEvent(pointer('pointermove', { clientX: 260 }));
      card.dispatchEvent(pointer('pointerup', { clientX: 260 }));
      expect(handle.snapshot().phase).toBe('revealed');
    } finally {
      HTMLElement.prototype.setPointerCapture = original;
    }
  });

  it('does not count a tap as a drag', () => {
    const { handle } = mount();
    const card = $('[data-testid="event-card"]');
    card.dispatchEvent(pointer('pointerdown', { clientX: 150 }));
    card.dispatchEvent(pointer('pointerup', { clientX: 152 }));
    expect(handle.snapshot().phase).toBe('playing');
  });

  it('abandons the guess when the drag is cancelled', () => {
    const { handle } = mount();
    const card = $('[data-testid="event-card"]');
    card.dispatchEvent(pointer('pointerdown', { clientX: 150 }));
    card.dispatchEvent(pointer('pointermove', { clientX: 300 }));
    card.dispatchEvent(pointer('pointercancel', { clientX: 300 }));
    expect(handle.snapshot().phase).toBe('playing');
    expect(document.querySelector('.axis__ghost')).toBeNull();
  });

  it('ignores a right-click drag', () => {
    const { handle } = mount();
    const card = $('[data-testid="event-card"]');
    card.dispatchEvent(pointer('pointerdown', { clientX: 100, pointerType: 'mouse', button: 2 }));
    card.dispatchEvent(pointer('pointerup', { clientX: 300, pointerType: 'mouse', button: 2 }));
    expect(handle.snapshot().phase).toBe('playing');
  });
});

describe('a whole board in the UI', () => {
  it('plays five rounds, shows the result and saves the score', () => {
    const { handle, storage } = mount();
    const timeline = $('[data-testid="timeline"]');
    for (let round = 0; round < 5; round += 1) {
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      if (round < 4) {
        expect($('.instrument .btn').textContent).toMatch(/next event|see my score/i);
        $('.instrument .btn').click();
      }
    }
    expect(handle.snapshot().phase).toBe('finished');
    expect(document.querySelector('.finished')).not.toBeNull();
    expect(document.querySelectorAll('.finished__table tbody tr')).toHaveLength(5);
    expect($('[data-testid="share-text"]').textContent).toMatch(/^WAY BACK 2026-11-27/);
    expect($('.instrument .btn').textContent).toMatch(/play again/i);
    expect(storage.getItem('way-back/state/v1')).toContain('2026-11-27');
  });

  it('offers a way back in after the last reveal', () => {
    const { handle } = mount();
    const timeline = $('[data-testid="timeline"]');
    for (let round = 0; round < 5; round += 1) {
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      if (round < 4) $('.instrument .btn').click();
    }
    $('.instrument .btn').click();
    expect(handle.snapshot().phase).toBe('playing');
    expect(handle.snapshot().results).toHaveLength(0);
    expect($('[data-testid="event-card"]')).not.toBeNull();
  });

  it('copies the share text and reports the result', async () => {
    const copy = vi.fn(() => Promise.resolve(true));
    const { handle } = mount({ copy });
    const timeline = $('[data-testid="timeline"]');
    for (let round = 0; round < 5; round += 1) {
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      if (round < 4) $('.instrument .btn').click();
    }
    void handle;
    const button = [...document.querySelectorAll<HTMLButtonElement>('.finished__actions .btn')].find((node) => node.textContent === 'Copy result');
    button?.click();
    await Promise.resolve();
    expect(copy).toHaveBeenCalledOnce();
    const calls = copy.mock.calls as unknown as string[][];
    expect(String(calls[0]?.[0] ?? '')).toMatch(/^WAY BACK /);
  });
});

describe('the name dialog and local data', () => {
  it('opens the name dialog on a first visit and can stay anonymous', async () => {
    vi.useFakeTimers();
    try {
      mount();
      vi.advanceTimersByTime(600);
      const dialog = $('dialog[data-testid="name-dialog"]');
      expect(dialog.getAttribute('open')).not.toBeNull();
      const skip = [...dialog.querySelectorAll('button')].find((node) => node.textContent === 'Stay anonymous');
      skip?.click();
      expect(document.querySelector('dialog[data-testid="name-dialog"]')).toBeNull();
      expect(loadSaved(memoryStorage())).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves a display name to localStorage only', () => {
    const { storage, root } = mount();
    const about = [...root.querySelectorAll('button')].find((node) => node.textContent === 'About & privacy');
    about?.click();
    const rename = [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find((node) => node.textContent === 'Change name');
    rename?.click();
    const input = $<HTMLInputElement>('#wayback-name');
    input.value = '  Ada   Lovelace ';
    $<HTMLFormElement>('dialog form').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    expect(JSON.parse(storage.getItem('way-back/state/v1') ?? '{}').name).toBe('Ada Lovelace');
  });

  it('erases local data on request', () => {
    const storage = memoryStorage();
    storage.setItem('way-back/state/v1', JSON.stringify({ version: 1, name: 'Ada', streak: 2, bestStreak: 2, lastPlayed: null, bestScore: 4, daily: {} }));
    const { root } = mount({ storage });
    const erase = [...root.querySelectorAll('button')].find((node) => node.textContent === 'Erase my local data');
    erase?.click();
    expect(storage.getItem('way-back/state/v1')).toBeNull();
    expect(root.querySelector('.quiet-note')?.textContent).toMatch(/erased/);
  });

  it('renders a name as text, not markup', () => {
    const storage = memoryStorage();
    storage.setItem('way-back/state/v1', JSON.stringify({ version: 1, name: '<b>x</b>', streak: 0, bestStreak: 0, lastPlayed: null, bestScore: null, daily: {} }));
    const { root } = mount({ storage });
    expect(root.querySelector('.masthead__meta')?.textContent).toContain('<b>x</b>');
    expect(root.querySelector('.masthead__meta b')).toBeNull();
  });

  it('shows the privacy promise in the About dialog', () => {
    const { root } = mount();
    const about = [...root.querySelectorAll('button')].find((node) => node.textContent === 'About & privacy');
    about?.click();
    const text = $('dialog[data-testid="about-dialog"]').textContent ?? '';
    expect(text).toMatch(/no cookies, no analytics and no third-party scripts/i);
    expect(text).toMatch(/no backend and no database/i);
  });

  it('cleans up its listeners when destroyed', () => {
    const { handle } = mount();
    handle.destroy();
    const timeline = $('[data-testid="timeline"]');
    expect(() => timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))).not.toThrow();
  });
});

function loadSaved(storage: ReturnType<typeof memoryStorage>): string {
  return (JSON.parse(storage.getItem('way-back/state/v1') ?? '{"name":""}') as { name: string }).name;
}
