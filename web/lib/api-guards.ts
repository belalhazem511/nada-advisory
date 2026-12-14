import { isIP } from 'node:net';

export const EDITOR_BODY_LIMIT_BYTES = 8 * 1024 * 1024;
export const LOGIN_BODY_LIMIT_BYTES = 4 * 1024;
export const SUBMISSION_BODY_LIMIT_BYTES = 64 * 1024;

/**
 * Deadline for cancellable editor preparation: reading the body (up to 8 MiB),
 * waiting for an image-validation slot (10 s native Sharp timeout), and waiting
 * for/executing a Cloudinary upload (60 s provider timeout). Persistence is not
 * cancelled by this deadline; see `change()` and the route comments.
 */
export const EDITOR_REQUEST_DEADLINE_MS = 90_000;

export class RequestBodyError extends Error {
  constructor(
    readonly status: 400 | 413,
    message: string,
  ) {
    super(message);
  }
}

export class RequestTimeoutError extends Error {
  readonly status = 408;
  constructor(message = 'Request timed out') {
    super(message);
    this.name = 'RequestTimeoutError';
  }
}

/** Raised when a session is no longer valid immediately before persistence. */
export class AuthorizationError extends Error {
  constructor(readonly status: 401 | 403 = 401) {
    super('Sign in required');
    this.name = 'AuthorizationError';
  }
}

export type RequestDeadline = {
  readonly signal: AbortSignal;
  /** True only when this deadline fired; a client disconnect is not a timeout. */
  didTimeOut(): boolean;
  /** Clear the timer and the parent listener. Safe to call more than once. */
  dispose(): void;
};

/**
 * Combine the client request signal with a server-side deadline. The derived
 * signal is safe for queued work and cancellable I/O; it is intentionally not
 * passed to store persistence, which must be allowed to finish once started.
 */
export function createRequestDeadline(
  clientSignal: AbortSignal | undefined,
  timeoutMs = EDITOR_REQUEST_DEADLINE_MS,
): RequestDeadline {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const forwardAbort = () => controller.abort(clientSignal?.reason);
  if (clientSignal) {
    if (clientSignal.aborted) controller.abort(clientSignal.reason);
    else clientSignal.addEventListener('abort', forwardAbort, { once: true });
  }

  timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new RequestTimeoutError());
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeOut: () => timedOut,
    dispose() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      clientSignal?.removeEventListener('abort', forwardAbort);
    },
  };
}

/** True for timeout or abort errors that should map to HTTP 408, not 400/503. */
export function isRequestAbort(error: unknown): boolean {
  return (
    error instanceof RequestTimeoutError ||
    (error instanceof Error &&
      (error.name === 'AbortError' ||
        error.name === 'TimeoutError' ||
        error.name === 'OperationCancelledError' ||
        error.name === 'ImageValidationCancelledError'))
  );
}

const safeActionErrors = new Set([
  'Not found',
  'Invalid status',
  'Invalid review privacy',
  'Invalid review',
  'Invalid content',
  'Invalid image',
  'Choose JPEG, PNG or WebP',
  'Maximum 5 MB',
  'Invalid image file',
  'Unknown action',
  'Invalid page',
  'Invalid layout',
  'Invalid field',
  'Invalid order',
  'Invalid navigation',
  'Order too long',
  'Reserved field',
  'Invalid text',
  'Invalid gallery or maximum 40 additional photos reached',
  'Invalid gallery',
  'Invalid original photo',
]);

export function publicActionError(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  if (safeActionErrors.has(error.message)) return error.message;
  if (error.message.startsWith('Cloudinary is not configured. Set ')) return error.message;
  if (
    error.message.startsWith('Could not store the photo on Cloudinary. Cloudinary upload failed (')
  ) {
    return 'Cloudinary upload failed. Please try again.';
  }
  return fallback;
}

export async function readJsonObject<T extends Record<string, unknown>>(
  request: Request,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) throw new RequestTimeoutError();
  const declaredLength = request.headers.get('content-length')?.trim();
  if (declaredLength && /^\d+$/.test(declaredLength)) {
    const declaredBytes = Number(declaredLength);
    if (!Number.isSafeInteger(declaredBytes) || declaredBytes > maxBytes) {
      throw new RequestBodyError(413, 'Request too large');
    }
  }

  if (!request.body) throw new RequestBodyError(400, 'Invalid JSON body');

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  // A stalled client must not hold the handler open indefinitely. `cancel()`
  // settles a pending `read()`; the checks below turn that into a 408.
  const onAbort = () => {
    reader.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    while (true) {
      if (signal?.aborted) throw new RequestTimeoutError();
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {}
        throw new RequestBodyError(413, 'Request too large');
      }
      chunks.push(value);
    }
    if (signal?.aborted) throw new RequestTimeoutError();
  } catch (error) {
    if (error instanceof RequestBodyError || error instanceof RequestTimeoutError) throw error;
    if (signal?.aborted) throw new RequestTimeoutError();
    throw new RequestBodyError(400, 'Invalid JSON body');
  } finally {
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new RequestBodyError(400, 'Invalid JSON body');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new RequestBodyError(400, 'Invalid JSON body');
  }
  return parsed as T;
}

export type RateLimitDecision = {
  allowed: boolean;
  retryAfterSeconds?: number;
};

type WindowRecord = { count: number; expiresAt: number };

export class FixedWindowRateLimiter {
  private readonly records = new Map<string, WindowRecord>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxEntries = 5000,
  ) {}

  private prune(now: number) {
    for (const [key, record] of this.records) {
      if (record.expiresAt <= now) this.records.delete(key);
    }
  }

  private denied(expiresAt: number, now: number): RateLimitDecision {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((expiresAt - now) / 1000)) };
  }

  check(key: string, now = Date.now()): RateLimitDecision {
    this.prune(now);
    const record = this.records.get(key);
    if (record && record.count >= this.limit) return this.denied(record.expiresAt, now);
    if (!record && this.records.size >= this.maxEntries)
      return this.denied(now + this.windowMs, now);
    return { allowed: true };
  }

  consume(key: string, now = Date.now()): RateLimitDecision {
    const decision = this.check(key, now);
    if (!decision.allowed) return decision;

    const record = this.records.get(key);
    if (record) record.count += 1;
    else this.records.set(key, { count: 1, expiresAt: now + this.windowMs });
    return { allowed: true };
  }

  clear(key: string) {
    this.records.delete(key);
  }

  get size() {
    return this.records.size;
  }
}

export function requestRateLimitKey(request: Request): string {
  if (process.env.VERCEL !== '1') return 'shared';
  const clientIp = request.headers.get('x-vercel-forwarded-for')?.trim() || '';
  return isIP(clientIp) ? `vercel:${clientIp}` : 'shared';
}
