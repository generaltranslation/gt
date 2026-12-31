import { codeOf } from './errors';
import {
  callerSignal,
  createTimeoutFetch,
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

async function inspectDeletion(response: Response, signal: AbortSignal) {
  let copy: Response;
  try {
    copy = response.clone();
  } catch {
    // Some fetch implementations cannot clone a readable body. Never replay an unverified deletion.
    return { response, stopRetrying: true };
  }
  // On abort, Node 20 and 22 mark the original body used, but the clone retains the abort reason.
  const body: unknown = await response.json().catch(() => undefined);
  return {
    response: copy,
    stopRetrying: signal.aborted || codeOf(body) === 'deletion_cleanup_failed',
  };
}

export function createRetryingFetch({
  fetch: fetchImplementation,
  retryPolicy,
  timeoutMs,
}: Pick<TransportOptions, 'fetch' | 'retryPolicy'> & {
  /** A signed upload has one deadline around the whole retry loop instead. */
  timeoutMs: number | null;
}): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const signal = callerSignal(input, init) ?? request.signal;
    const maxRetries = retryPolicy === 'none' ? 0 : MAX_RETRIES;
    const isReadOnlyPost =
      request.method === 'POST' &&
      READ_ONLY_POST_PATHNAME.test(new URL(request.url).pathname);
    const isIdempotent =
      IDEMPOTENT_METHODS.has(request.method) || isReadOnlyPost;

    let attempt = 0;
    let stopRetrying = false;
    const send: typeof fetch = async (input, init) => {
      const response = await fetchImplementation(input, init);
      if (
        request.method === 'DELETE' &&
        response.status === 500 &&
        attempt < maxRetries
      ) {
        const inspected = await inspectDeletion(
          response,
          init?.signal ?? signal
        );
        stopRetrying = inspected.stopRetrying;
        return inspected.response;
      }
      return response;
    };
    const sendAttempt =
      timeoutMs === null
        ? send
        : createTimeoutFetch({ fetch: send, timeoutMs });

    for (; attempt <= maxRetries; attempt++) {
      let response: Response | undefined;
      try {
        response = await sendAttempt(request.clone(), { signal });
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
      if (response && (stopRetrying || attempt === maxRetries)) return response;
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
