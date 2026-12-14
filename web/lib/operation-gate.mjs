/** Bounded process-local capacity gate for work that cannot be cancelled safely. */
export class OperationBusyError extends Error {
  constructor(retryAfterSeconds = 1) {
    super('Service capacity is busy. Please retry shortly.');
    this.name = 'OperationBusyError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class OperationCancelledError extends Error {
  constructor() {
    super('Operation was cancelled before it started.');
    this.name = 'OperationCancelledError';
  }
}

export class BoundedOperationGate {
  #active = 0;
  #queue = [];

  constructor(maxActive, maxWaiting) {
    if (!Number.isSafeInteger(maxActive) || maxActive < 1)
      throw new TypeError('Invalid active limit');
    if (!Number.isSafeInteger(maxWaiting) || maxWaiting < 0)
      throw new TypeError('Invalid waiting limit');
    this.maxActive = maxActive;
    this.maxWaiting = maxWaiting;
  }

  get active() {
    return this.#active;
  }
  get waiting() {
    return this.#queue.length;
  }

  tryAcquire() {
    if (this.#active >= this.maxActive || this.#queue.length) return undefined;
    this.#active += 1;
    return this.#releaseFactory();
  }

  acquire(signal) {
    if (signal?.aborted) return Promise.reject(new OperationCancelledError());
    const immediate = this.tryAcquire();
    if (immediate) return Promise.resolve(immediate);
    if (this.#queue.length >= this.maxWaiting) return Promise.reject(new OperationBusyError());

    return new Promise((resolve, reject) => {
      const waiter = { signal, resolve, reject, onAbort: undefined };
      if (signal) {
        waiter.onAbort = () => {
          const index = this.#queue.indexOf(waiter);
          if (index >= 0) this.#queue.splice(index, 1);
          signal.removeEventListener('abort', waiter.onAbort);
          reject(new OperationCancelledError());
        };
        signal.addEventListener('abort', waiter.onAbort, { once: true });
        if (signal.aborted) {
          waiter.onAbort();
          return;
        }
      }
      this.#queue.push(waiter);
    });
  }

  #releaseFactory() {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      while (this.#queue.length) {
        const waiter = this.#queue.shift();
        if (waiter.signal && waiter.onAbort)
          waiter.signal.removeEventListener('abort', waiter.onAbort);
        if (waiter.signal?.aborted) {
          waiter.reject(new OperationCancelledError());
          continue;
        }
        waiter.resolve(this.#releaseFactory());
        return;
      }
      this.#active -= 1;
    };
  }
}

const processGates = Symbol.for('nada-advisory.operation-gates');

/** Keep capacity shared across Next.js development module reloads in one process. */
export function getProcessOperationGate(name, maxActive, maxWaiting) {
  const root = globalThis;
  const gates = root[processGates] ?? (root[processGates] = new Map());
  if (!gates.has(name)) gates.set(name, new BoundedOperationGate(maxActive, maxWaiting));
  return gates.get(name);
}
