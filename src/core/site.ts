/**
 * The privacy promise as executable rules. The game is a static page with no
 * backend, no cookies, no analytics and no third-party scripts; the only data
 * that exists is the display name and scores in localStorage, and nothing is
 * ever transmitted.
 */

export const STORAGE_PREFIX = 'way-back/';

/** Every key the app is allowed to write, in full. */
export const ALLOWED_STORAGE_KEYS: readonly string[] = [`${STORAGE_PREFIX}state/v1`];

/** localStorage keys the app owns; anything else on the origin is not ours. */
export function isOwnedKey(key: string): boolean {
  return ALLOWED_STORAGE_KEYS.includes(key);
}

/** What the privacy policy says, rendered verbatim in the About dialog. */
export const PRIVACY_POLICY: readonly string[] = [
  'WAY BACK has no accounts, no cookies, no analytics and no third-party scripts, and it makes no network requests after the page loads. There is no backend and no database.',
  'The only things stored are the display name you choose, today\'s board id, your streaks and your scores — all in this browser\'s localStorage. Nothing is ever sent anywhere. Clearing site data, or the "Erase my local data" button, removes all of it.',
  'Each event carries a citation link you can open yourself, which is why the app only contacts a server when you choose to follow a source.',
];

export type UrlVerdict = 'internal' | 'external' | 'blocked';

/**
 * Where a link may point. Only per-event citations may leave the page, and
 * only when the person clicks them; nothing may load from another origin.
 */
export function classifyUrl(raw: string, base: string, citationHost = 'en.wikipedia.org'): UrlVerdict {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return 'blocked';
  }
  if (url.protocol === 'javascript:' || url.protocol === 'data:' || url.protocol === 'blob:') return 'blocked';
  if (url.host === new URL(base).host) return 'internal';
  if (url.protocol === 'https:' && url.host === citationHost) return 'external';
  return 'blocked';
}
