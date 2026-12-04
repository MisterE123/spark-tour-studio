export declare const MAX_IN_FLIGHT: number;
export declare const RAISE_AFTER: number;
export declare const ATTEMPTS: number;
export declare const FIRST_RETRY_DELAY_MS: number;
export declare const MAX_RETRY_DELAY_MS: number;
export declare const STALL_MS: number;

export declare class HttpError extends Error {
  readonly status: number;
  constructor(url: string, status: number);
}
export declare class StallError extends Error {
  constructor(url: string, ms: number);
}

export declare class TruncatedError extends Error {
  readonly received: number;
  readonly length: number;
  constructor(url: string, received: number, length: number);
}

export declare function isRetryable(error: unknown): boolean;
export declare function retryDelay(attempt: number, random?: () => number): number;
export declare function sleep(ms: number, signal?: AbortSignal): Promise<void>;

export interface RequestTicket { readonly round: number; released: boolean }

export declare class RequestLimiter {
  readonly max: number;
  readonly min: number;
  readonly raiseAfter: number;
  readonly cap: number;
  readonly open: number;
  readonly peak: number;
  readonly queued: number;
  readonly counts: { succeeded: number; failed: number; decreases: number };
  constructor(options?: { max?: number; min?: number; raiseAfter?: number });
  tryAcquire(): RequestTicket | undefined;
  acquire(signal?: AbortSignal): Promise<RequestTicket>;
  release(ticket: RequestTicket): void;
  succeeded(ticket?: RequestTicket): void;
  failed(ticket?: RequestTicket): void;
}

export declare const sceneRequests: RequestLimiter;

export interface FetchWithRetryOptions {
  signal?: AbortSignal;
  limiter?: RequestLimiter | null;
  attempts?: number;
  stallMs?: number;
  fetch?: typeof fetch;
  delay?: (attempt: number) => number;
  onRetry?: (error: unknown, attempt: number) => void;
}

export declare function fetchWithRetry<T>(url: string, read: (response: Response, signal: AbortSignal) => Promise<T>, options?: FetchWithRetryOptions): Promise<T>;
