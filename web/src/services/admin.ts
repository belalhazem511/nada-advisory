import { errorOf, isRecord } from './api/client';
import type { EntryDto } from '@/shared/types/api';

export type EntriesResult = { status: 'ok'; entries: EntryDto[] } | { status: 'unauthorized' };

export function isEntryList(value: unknown): value is EntryDto[] {
  return Array.isArray(value);
}

/**
 * GET /api/admin. 401 is returned as a result (not thrown) because the two
 * callers react differently: the inbox shows its login form, the reviews page
 * redirects to /admin.
 */
export async function loadEntries(fallback: string): Promise<EntriesResult> {
  const response = await fetch('/api/admin', { cache: 'no-store' });
  if (response.status === 401) return { status: 'unauthorized' };
  if (!response.ok) throw Error(fallback);
  const payload: unknown = await response.json();
  const entries = isRecord(payload) && isEntryList(payload.entries) ? payload.entries : [];
  return { status: 'ok', entries };
}

/** POST /api/admin for any action. Caller supplies its own fallback wording. */
export async function runAdminAction(
  body: Record<string, unknown>,
  fallback: string,
): Promise<unknown> {
  const response = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json();
  if (!response.ok) throw Error(errorOf(payload, fallback));
  return payload;
}
