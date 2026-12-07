export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reproduces the old `payload.error || fallback` selection at each call site.
 * Sites keep their own fallback wording; this only picks the server's message
 * when it is a non-empty string.
 */
export function errorOf(payload: unknown, fallback: string): string {
  if (isRecord(payload)) {
    const value = payload.error;
    if (typeof value === 'string' && value) return value;
  }
  return fallback;
}
