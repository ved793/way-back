import type { HistoryEvent } from './types';

export type DatasetIssue = string;

const MIN_EVENTS = 120;

/**
 * Validate the raw dataset. Every event must carry a year, a label and a real
 * citation URL; ids must be unique and URL-safe. Returns a list of problems —
 * an empty list means the dataset is shippable.
 */
export function validateDataset(raw: unknown): DatasetIssue[] {
  const issues: DatasetIssue[] = [];
  if (!Array.isArray(raw)) {
    return ['Dataset must be an array of events'];
  }
  if (raw.length < MIN_EVENTS) {
    issues.push(`Dataset has ${raw.length} events, at least ${MIN_EVENTS} are required`);
  }
  const seen = new Set<string>();
  raw.forEach((entry, index) => {
    const where = `event[${index}]`;
    if (typeof entry !== 'object' || entry === null) {
      issues.push(`${where} is not an object`);
      return;
    }
    const event = entry as Record<string, unknown>;
    if (typeof event.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(event.id)) {
      issues.push(`${where}.id must be a lowercase kebab-case string`);
    } else if (seen.has(event.id)) {
      issues.push(`${where}.id "${event.id}" is duplicated`);
    } else {
      seen.add(event.id);
    }
    if (typeof event.year !== 'number' || !Number.isSafeInteger(event.year) || event.year === 0) {
      issues.push(`${where}.year must be a non-zero integer (negative for BCE)`);
    }
    if (typeof event.label !== 'string' || event.label.trim().length === 0) {
      issues.push(`${where}.label must be a non-empty string`);
    } else if (event.label.length > 140) {
      issues.push(`${where}.label must be at most 140 characters`);
    }
    if ('note' in event && event.note !== undefined) {
      if (typeof event.note !== 'string' || event.note.trim().length === 0) {
        issues.push(`${where}.note must be a non-empty string when present`);
      }
    }
    if (typeof event.source !== 'string' || !isCitationUrl(event.source)) {
      issues.push(`${where}.source must be an https URL`);
    }
  });
  return issues;
}

export function isCitationUrl(value: string): boolean {
  if (!/^https:\/\/[^\s]+$/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.length > 3 && Boolean(url.hostname.includes('.'));
  } catch {
    return false;
  }
}

export function assertValidDataset(raw: unknown): HistoryEvent[] {
  const issues = validateDataset(raw);
  if (issues.length > 0) {
    throw new Error(`History dataset is invalid:\n${issues.join('\n')}`);
  }
  return raw as HistoryEvent[];
}

/** Freeze a validated dataset so nothing at runtime can mutate it. */
export function loadEvents(raw: unknown): readonly HistoryEvent[] {
  const events = assertValidDataset(raw);
  return Object.freeze(
    events.map((event) =>
      Object.freeze({
        id: event.id,
        year: event.year,
        label: event.label,
        ...(event.note ? { note: event.note } : {}),
        source: event.source,
      }),
    ),
  );
}
