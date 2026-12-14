export class OperationBusyError extends Error {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds?: number);
}

export class OperationCancelledError extends Error {
  constructor();
}

export class BoundedOperationGate {
  readonly maxActive: number;
  readonly maxWaiting: number;
  readonly active: number;
  readonly waiting: number;
  constructor(maxActive: number, maxWaiting: number);
  tryAcquire(): (() => void) | undefined;
  acquire(signal?: AbortSignal): Promise<() => void>;
}

export function getProcessOperationGate(
  name: string,
  maxActive: number,
  maxWaiting: number,
): BoundedOperationGate;
