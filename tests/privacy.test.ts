import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ALLOWED_STORAGE_KEYS, PRIVACY_POLICY, STORAGE_PREFIX, classifyUrl, isOwnedKey } from '../src/core/site';
import { STORAGE_KEY } from '../src/core/storage';

// happy-dom swaps `import.meta.url`; the suite always runs from the repo root.
const root = process.cwd();

function filesIn(dir: string, extension: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...filesIn(full, extension));
    else if (full.endsWith(extension)) found.push(full);
  }
  return found;
}

const sources = filesIn(join(root, 'src'), '.ts').filter((file) => !file.endsWith('vite-env.d.ts'));
const markup = readFileSync(join(root, 'index.html'), 'utf8');
const read = (file: string): string => readFileSync(file, 'utf8');

/** Strip comments so prose about privacy does not count as code. */
const code = (file: string): string => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('nothing is transmitted', () => {
  it.each(sources.map((file) => [relative(root, file), file] as const))('%s makes no network calls', (_name, file) => {
    const text = code(file);
    for (const banned of [/\bfetch\s*\(/, /XMLHttpRequest/, /navigator\.sendBeacon/, /new WebSocket/, /EventSource/, /\bimport\s*\(/, /navigator\.geolocation/, /serviceWorker/]) {
      expect(text, banned.toString()).not.toMatch(banned);
    }
  });

  it('the page loads only its own module, stylesheet and icon', () => {
    expect(markup.match(/<script[^>]*src="([^"]+)"/g)).toHaveLength(1);
    const origins = [...markup.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((match) => match[1] as string);
    for (const value of origins) {
      expect(value.startsWith('./') || value.startsWith('/'), value).toBe(true);
    }
    expect(markup).not.toMatch(/https?:\/\//);
  });

  it('ships no third-party script tags to load', () => {
    expect(markup).not.toMatch(/<script[^>]*src="https?:/);
    expect(markup).not.toMatch(/google-analytics|gtag|plausible|hotjar|segment|mixpanel/i);
  });
});

describe('nothing personal is stored', () => {
  it('writes exactly one localStorage key', () => {
    expect(ALLOWED_STORAGE_KEYS).toEqual([STORAGE_KEY]);
    for (const file of sources) {
      const text = code(file);
      const calls = [...text.matchAll(/localStorage\.setItem\(\s*(?:'([^']+)'|"([^"]+)"|`([^`]+)`)/g)].map((match) => match[1] ?? match[2] ?? match[3]);
      for (const key of calls) expect(key, file).toBe(STORAGE_KEY);
    }
  });

  it('never touches cookies, sessions or other keys', () => {
    for (const file of sources) {
      const text = code(file);
      expect(text, file).not.toMatch(/document\.cookie/);
      expect(text, file).not.toMatch(/sessionStorage/);
      expect(text, file).not.toMatch(/indexedDB/);
      expect(text, file).not.toMatch(/caches\.(open|match)/);
      expect(text, file).not.toMatch(/navigator\.(clipboard\.)?read/);
    }
  });

  it('only the app prefix is ours', () => {
    expect(STORAGE_KEY.startsWith(STORAGE_PREFIX)).toBe(true);
    expect(isOwnedKey(STORAGE_KEY)).toBe(true);
    expect(isOwnedKey('_ga')).toBe(false);
    expect(isOwnedKey('cookie_consent')).toBe(false);
  });

  it('states the promise in the About dialog, word for word', () => {
    expect(PRIVACY_POLICY.join(' ')).toMatch(/no cookies, no analytics and no third-party scripts/i);
    expect(PRIVACY_POLICY.join(' ')).toMatch(/no backend and no database/i);
    expect(PRIVACY_POLICY.join(' ')).toMatch(/localStorage/);
    const app = read(join(root, 'src/ui/app.ts'));
    expect(app).toContain('PRIVACY_POLICY.map');
  });
});

describe('links', () => {
  const base = 'https://game.example/way-back/';
  it.each([
    ['./favicon.svg', 'internal'],
    ['https://game.example/way-back/x', 'internal'],
    ['https://en.wikipedia.org/wiki/Apollo_11', 'external'],
    ['https://example.com/tracker.js', 'blocked'],
    ['http://en.wikipedia.org/wiki/Apollo_11', 'blocked'],
    ['javascript:alert(1)', 'blocked'],
    ['data:text/html,<script>', 'blocked'],
    ['blob:https://game.example/x', 'blocked'],
  ])('classifies %s as %s', (url, verdict) => {
    expect(classifyUrl(url, base)).toBe(verdict);
  });
});
