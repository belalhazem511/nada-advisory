import { errorOf } from './api/client';
import type { VisualData } from '@/shared/types/visual';

export class VisualActionError extends Error {
  status: number;
  requiresConfirmation: boolean;
  constructor(message: string, status: number, requiresConfirmation = false) {
    super(message);
    this.name = 'VisualActionError';
    this.status = status;
    this.requiresConfirmation = requiresConfirmation;
  }
}

/** POST /api/visual. Response replaces the client state, as before. */
export async function saveVisual(body: Record<string, unknown>): Promise<VisualData> {
  const response = await fetch('/api/visual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
    const requiresConfirmation = Boolean(
      payload &&
        typeof payload === 'object' &&
        'requiresConfirmation' in payload &&
        (payload as { requiresConfirmation?: unknown }).requiresConfirmation === true,
    );
    throw new VisualActionError(
      errorOf(payload, 'Save failed'),
      response.status,
      requiresConfirmation,
    );
  }
  return payload as VisualData;
}

/** POST /api/admin {action:'logout'}. The old code never parsed the body here. */
export async function signOut(): Promise<void> {
  const response = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'logout' }),
  });
  if (!response.ok) throw Error('Logout failed');
}
