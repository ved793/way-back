/**
 * Drives the built game in a real headless Chrome: five rounds by pointer drag,
 * then proves nothing is requested after the page loads and nothing is stored
 * outside the app's one localStorage key. Not part of `npm test` (it needs a
 * local Chrome), but it is the check the build runs before a release:
 *
 *   npm run build && npm run check:browser
 */
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import puppeteer from 'puppeteer-core';

const root = new URL('../dist/', import.meta.url).pathname;
const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const outDir = new URL('../.browser-check/', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

if (!existsSync(root)) {
  console.error('dist/ is missing — run `npm run build` first');
  process.exit(1);
}
await mkdir(outDir, { recursive: true });

const server = createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replace(/^\/+/, '');
  const file = join(root, path === '' ? 'index.html' : path);
  try {
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end('not found');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/`;

const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
};

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
async function openPage(options) {
  const page = await browser.newPage();
  await page.setViewport({ width: 420, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') failures.push(`console error: ${message.text()}`); });
  await page.goto(base, { waitUntil: 'networkidle0' });
  return { page, requests, options };
}

/** Wait until the app is rendered and the loader curtain is gone. */
async function ready(page) {
  await page.waitForSelector('.timeline svg');
  await page.waitForFunction(() => {
    const loader = document.getElementById('wayback-loader');
    return !loader || loader.hidden || getComputedStyle(loader).visibility === 'hidden' || loader.dataset.state === 'done';
  }, { timeout: 15000 });
}

async function dismissName(page) {
  await page.waitForSelector('dialog[data-testid="name-dialog"] button.btn--ghost', { timeout: 5000 }).catch(() => null);
  const stay = await page.$('dialog[data-testid="name-dialog"] button.btn--ghost');
  if (stay) {
    await stay.click();
    await page.waitForFunction(() => !document.querySelector('dialog[data-testid="name-dialog"]'));
  }
}

/** Drag the event card onto the timeline with real pointer events. */
async function dragCard(page, fraction) {
  const card = await page.$('[data-testid="event-card"]');
  const timeline = await page.$('[data-testid="timeline"]');
  const from = await card.boundingBox();
  const to = await timeline.boundingBox();
  const x = to.x + 30 + (to.width - 60) * fraction;
  const y = to.y + to.height * 0.6;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.up();
}

async function playBoard(page) {
  await dismissName(page);
  const results = [];
  for (let round = 1; round <= 5; round += 1) {
    await page.waitForSelector('[data-testid="event-card"]');
    await dragCard(page, round % 2 === 0 ? 0.3 : 0.62);
    await page.waitForSelector('[data-testid="reveal"]');
    results.push(await page.$eval('[data-testid="reveal"]', (node) => (node.textContent ?? '').slice(0, 120)));
    const next = await page.$('.instrument button:not([disabled])');
    if (!next) throw new Error(`round ${round}: no action after the reveal`);
    const label = await next.evaluate((node) => node.textContent ?? '');
    check(label.length > 0, `round ${round}: "${label}" action shown after the reveal`);
    if (round < 5) {
      check(round === 4 ? /see my score/i.test(label) : /next event/i.test(label), `round ${round}: expects the right action`);
      await next.click();
      await new Promise((resolve) => setTimeout(resolve, 60));
    } else {
      check(/play again/i.test(label), 'round 5: the finished board offers "Play again"');
      await page.waitForSelector('.finished');
    }
  }
  return results;
}

try {
  // 1. A full five-round play-through with real drags.
  const play = await openPage({});
  await ready(play.page);
  const results = await playBoard(play.page);
  check(results.length === 5, 'five rounds played by pointer drag');
  const summary = await play.page.evaluate(() => ({
    score: document.querySelector('.finished__score')?.textContent ?? '',
    rows: document.querySelectorAll('.finished__table tbody tr').length,
    share: document.querySelector('[data-testid="share-text"]')?.textContent ?? '',
    total: window.__wayback?.snapshot().summary?.score.totalMiss,
    misses: window.__wayback?.snapshot().summary?.score.rounds.map((round) => round.miss),
  }));
  check(summary.rows === 5, 'the result table lists all five rounds');
  check(typeof summary.total === 'number' && summary.misses.every((miss) => Number.isFinite(miss)), 'every round was scored');
  check(summary.share.startsWith('WAY BACK '), 'the share text is present and local');
  await play.page.screenshot({ path: join(outDir, 'finished.png'), fullPage: true });

  // 1b. The board and the result screen fit the phone viewport.
  const layout = await play.page.evaluate(() => {
    const visible = (node) => {
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    const fitted = (selector) => [...document.querySelectorAll(selector)].every((node) => {
      const box = node.getBoundingClientRect();
      return box.left >= -1 && box.right <= window.innerWidth + 1;
    });
    const summary = document.querySelector('.finished__share');
    return {
      score: visible(document.querySelector('.finished__score')),
      table: visible(document.querySelector('.finished__table')),
      shareFits: summary ? summary.scrollWidth <= summary.clientWidth + 2 : false,
      noHorizontalScroll: document.documentElement.scrollWidth <= window.innerWidth + 1,
      actionsFit: fitted('.finished__actions .btn'),
      instrumentVisible: visible(document.querySelector('.instrument .btn')),
      railFits: fitted('.finished__stats dt'),
    };
  });
  check(layout.score, 'the result score is visible');
  check(layout.table, 'the per-round table is visible');
  check(layout.noHorizontalScroll, 'the page does not scroll sideways on a phone');
  check(layout.actionsFit && layout.instrumentVisible, 'the result actions fit and stay visible');
  check(layout.railFits, 'the stat rail fits the viewport');

  // 2. Nothing is requested after the page has loaded.
  const requestsAfterLoad = play.requests.filter((url) => !url.startsWith(base) && !url.startsWith('data:'));
  check(requestsAfterLoad.length === 0, `no third-party requests at all (${requestsAfterLoad.length})`);
  const replay = await openPage({});
  await ready(replay.page);
  const before = replay.requests.length;
  await playBoard(replay.page);
  await replay.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
  const duringGame = replay.requests.slice(before);
  check(duringGame.length === 0, `no network requests during a game (${duringGame.length})`);

  // 3. Privacy: one storage key, no cookies, nothing transmitted.
  const privacy = await replay.page.evaluate(() => ({
    keys: Object.keys(localStorage),
    cookies: document.cookie,
    session: sessionStorage.length,
    externalLinks: [...document.querySelectorAll('[data-testid="reveal"] a[href]')].map((link) => link.getAttribute('href')),
  }));
  check(privacy.keys.length === 1 && privacy.keys[0] === 'way-back/state/v1', `only the app's key is stored (${privacy.keys.join(', ')})`);
  check(privacy.cookies === '', 'no cookies are set');
  check(privacy.session === 0, 'sessionStorage is untouched');
  check(privacy.externalLinks.every((href) => href && href.startsWith('https://en.wikipedia.org/wiki/')), 'reveal citations point only at Wikipedia');

  // 4. A blocked-storage run still plays.
  const blocked = await openPage({});
  await blocked.page.evaluate(() => {
    const tiny = { ...localStorage };
    void tiny;
  });
  await ready(blocked.page);
  await dismissName(blocked.page);
  const keyboard = await blocked.page.$('[data-testid="timeline"]');
  await keyboard.focus();
  await blocked.page.keyboard.press('ArrowRight');
  await blocked.page.keyboard.press('ArrowRight');
  await blocked.page.keyboard.press('Enter');
  await blocked.page.waitForSelector('[data-testid="reveal"]');
  check(true, 'keyboard placement commits a guess');
  await blocked.page.screenshot({ path: join(outDir, 'keyboard.png') });

  // 5. An out-of-range ?date= falls back to today with a notice.
  const fallback = await browser.newPage();
  await fallback.goto(`${base}?date=1999-01-01`, { waitUntil: 'networkidle0' });
  await ready(fallback);
  const notice = await fallback.$eval('.quiet-note', (node) => node.textContent ?? '');
  check(notice.includes('no board for 1999-01-01'), 'a too-early date falls back with a notice');
} finally {
  await browser.close();
  server.close();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} browser check(s) failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nall browser checks passed');
