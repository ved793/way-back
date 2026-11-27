/**
 * Live citation check: every shipped event's Wikipedia page must exist.
 * Uses the MediaWiki API in batches of 50 titles (one request per batch), so a
 * full run is a handful of calls. Network-bound, so it is not part of
 * `npm test`; run it before a release:
 *
 *   npm run check:citations
 *
 * Options: CITATION_TIMEOUT_MS (default 20000).
 */
import { readFile } from 'node:fs/promises';

const events = JSON.parse(await readFile(new URL('../src/data/events.json', import.meta.url), 'utf8'));
const timeout = Number(process.env.CITATION_TIMEOUT_MS ?? 20000);
const api = 'https://en.wikipedia.org/w/api.php';
const failures = [];

function titleOf(source) {
  const url = new URL(source);
  if (url.host !== 'en.wikipedia.org' || !url.pathname.startsWith('/wiki/')) return null;
  return decodeURIComponent(url.pathname.slice('/wiki/'.length)).replace(/_/g, ' ');
}

async function queryBatch(titles, attempt = 0) {
  const params = new URLSearchParams({ action: 'query', format: 'json', redirects: '1', titles: titles.join('|'), origin: '*' });
  const response = await fetch(`${api}?${params}`, { signal: AbortSignal.timeout(timeout), headers: { 'user-agent': 'way-back-citation-check/1.0' } });
  if (response.status === 429 && attempt < 5) {
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    return queryBatch(titles, attempt + 1);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json());
}

const groups = new Map();
for (const event of events) {
  const title = titleOf(event.source);
  if (!title) {
    failures.push(`${event.id}: ${event.source} is not an en.wikipedia.org article URL`);
    continue;
  }
  if (!groups.has(title)) groups.set(title, []);
  groups.get(title).push(event.id);
}

const titles = [...groups.keys()];
for (let start = 0; start < titles.length; start += 50) {
  const batch = titles.slice(start, start + 50);
  let data;
  try {
    data = await queryBatch(batch);
  } catch (error) {
    failures.push(`batch ${start / 50 + 1}: ${error instanceof Error ? error.message : String(error)}`);
    continue;
  }
  const pages = Object.values(data.query?.pages ?? {});
  for (const page of pages) {
    if (page.missing !== undefined || page.invalid !== undefined) {
      const ids = groups.get(page.title ?? '') ?? batch.filter((title) => title.toLowerCase() === String(page.title ?? '').toLowerCase());
      failures.push(`${(ids ?? []).join(', ') || page.title}: article "${page.title}" does not exist`);
    }
  }
  console.log(`checked ${Math.min(start + batch.length, titles.length)}/${titles.length} pages`);
}

if (failures.length > 0) {
  console.error(`${failures.length} citation problem(s):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`${events.length} events, ${titles.length} citation pages: all resolve`);
