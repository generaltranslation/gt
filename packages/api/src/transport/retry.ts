import { codeOf } from './errors';
import {
  callerSignal,
  MAX_TIMER_DELAY_MS,
  rateLimitDelayMs,
  type RetryPolicy,
  type TransportOptions,
} from './transport';

const MAX_RETRIES = 3;
const INITIAL_DELAY_MS = 500;
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
// queryFiles and queryFilesContent only read, so they retry like idempotent methods.
const READ_ONLY_POST_PATHNAME =
  /\/v2\/projects\/[^/]+\/files(?:\/content)?\/query$/;

/** Resolves after `ms`, or as soon as `signal` aborts. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const wake = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', wake);
      resolve();
    };
    const timer = setTimeout(wake, ms);
    signal.addEventListener('abort', wake, { once: true });
  });
}

function retryDelay(
  response: Response | undefined,
  attempt: number,
  retryPolicy: RetryPolicy
): number {
  if (response?.status === 429) return rateLimitDelayMs(response);
  return (
    INITIAL_DELAY_MS * (retryPolicy === 'linear' ? attempt + 1 : 2 ** attempt)
  );
}

// A native fetch stream may reject a global TransformStream supplied by a polyfill.
async function readDeletionBody(
  copy: Response,
  signal: AbortSignal
): Promise<unknown> {
  if (!copy.body?.getReader || typeof TextDecoder === 'undefined')
    return copy.json();
  const reader = copy.body.getReader();
  const cancel = () => {
    // The error may already have closed the stream.
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const decoder = new TextDecoder();
    let text = '';
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

// Inspect a copy so send() can return the received response even if inspection is interrupted.
async function preserveDeletion(
  response: Response,
  signal: AbortSignal,
  remainingMs: number
) {
  if (signal.aborted || remainingMs <= 0) return true;
  let copy: Response;
  try {
    copy = response.clone();
  } catch {
    // Some fetch implementations cannot clone a readable body. Never replay an unverified deletion.
    return true;
  }
  const controller = new AbortController();
  const stop = () => controller.abort();
  const interrupted = new Promise<boolean>((resolve) => {
    controller.signal.addEventListener('abort', () => resolve(true), {
      once: true,
    });
  });
  const timer = setTimeout(stop, Math.min(remainingMs, MAX_TIMER_DELAY_MS));
  signal.addEventListener('abort', stop, { once: true });
  try {
    const committed = readDeletionBody(copy, controller.signal).then(
      (body: unknown) => codeOf(body) === 'deletion_cleanup_failed',
      () => false
    );
    return await Promise.race([committed, interrupted]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

export function createRetryingFetch({
  fetch: fetchImplementation,
  retryPolicy,
  timeoutMs,
}: TransportOptions): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const signal = callerSignal(input, init) ?? request.signal;
    const maxRetries = retryPolicy === 'none' ? 0 : MAX_RETRIES;
    const isReadOnlyPost =
      request.method === 'POST' &&
      READ_ONLY_POST_PATHNAME.test(new URL(request.url).pathname);
    const isIdempotent =
      IDEMPOTENT_METHODS.has(request.method) || isReadOnlyPost;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const started = request.method === 'DELETE' ? Date.now() : 0;
      let response: Response | undefined;
      try {
        response = await fetchImplementation(request.clone(), { signal });
      } catch (error) {
        if (signal.aborted || attempt === maxRetries || !isIdempotent) {
          throw error;
        }
      }

      if (
        response &&
        response.status !== 429 &&
        (response.status < 500 || !isIdempotent)
      ) {
        return response;
      }
      if (response && attempt === maxRetries) return response;
      if (request.method === 'DELETE' && response?.status === 500) {
        if (
          await preserveDeletion(
            response,
            signal,
            timeoutMs - (Date.now() - started)
          )
        )
          return response;
      }
      // Caller gave up (e.g. a poll deadline); don't sleep through the abort.
      if (signal.aborted) {
        if (response) return response;
        throw signal.reason;
      }

      await sleep(retryDelay(response, attempt, retryPolicy), signal);
      // As before the sleep: the caller sees the last response, not a
      // cancellation, so it can tell a rate limit from its own timeout.
      if (signal.aborted) {
        if (response) return response;
        throw signal.reason;
      }
      // Drain the discarded failure's body so undici can release the socket.
      // An already errored stream rejects cancel() with the original read failure.
      void response?.body?.cancel().catch(() => undefined);
    }

    throw new Error('Max retries exceeded');
  };
}
