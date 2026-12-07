import { errorOf } from './api/client';
import type { ReviewDto, SubmissionInput } from '@/shared/types/api';

/** The list endpoint only ever returns a JSON array; the old code checked that much. */
export function isReviewList(value: unknown): value is ReviewDto[] {
  return Array.isArray(value);
}

/** GET /api/submissions. Same failure behaviour as before: any problem yields []. */
export async function listPublishedReviews(): Promise<ReviewDto[]> {
  try {
    const response = await fetch('/api/submissions', { cache: 'no-store' });
    if (!response.ok) return [];
    const payload: unknown = await response.json();
    return isReviewList(payload) ? payload : [];
  } catch {
    return [];
  }
}

/** POST /api/submissions. The caller supplies its own fallback wording. */
export async function createSubmission(input: SubmissionInput, fallback: string): Promise<void> {
  const response = await fetch('/api/submissions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const payload: unknown = await response.json();
  if (!response.ok) throw Error(errorOf(payload, fallback));
}
