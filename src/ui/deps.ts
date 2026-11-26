import type { HistoryEvent } from '../core/types';
import { memoryStorage, type StorageLike } from '../core/storage';
import { BUILD_DATE, } from '../data/build';
import { EVENTS } from '../data/events';
import { el } from './dom';

export interface AppDeps {
  readonly events: readonly HistoryEvent[];
  readonly buildDate: string;
  readonly now: () => Date;
  readonly storage: StorageLike;
  readonly readParams: () => readonly string[];
  readonly copy: (text: string) => Promise<boolean>;
}

/** localStorage if it works, a throwaway store in private mode / when blocked. */
export function safeStorage(target: Storage = window.localStorage): StorageLike {
  try {
    const probe = '__wayback_probe__';
    target.setItem(probe, '1');
    target.removeItem(probe);
    return target;
  } catch {
    return memoryStorage();
  }
}

export function clipboardCopy(textValue: string): Promise<boolean> {
  const write = async (): Promise<boolean> => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(textValue);
        return true;
      }
    } catch {
      /* fall through */
    }
    try {
      const area = el('textarea', { class: 'sr-only', readonly: true });
      area.value = textValue;
      document.body.append(area);
      area.select();
      const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
      area.remove();
      return ok;
    } catch {
      return false;
    }
  };
  return write();
}

export function defaultDeps(): AppDeps {
  return {
    events: EVENTS,
    buildDate: BUILD_DATE,
    now: () => new Date(),
    storage: safeStorage(),
    readParams: () => Array.from(new URLSearchParams(window.location.search).values()),
    copy: clipboardCopy,
  };
}
