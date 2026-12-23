import { codeOf } from './errors';
import {
  callerSignal,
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

export function createRetryingFetch({
  fetch: fetchImplementation,
  retryPolicy,
}: Pick<TransportOptions, 'fetch' | 'retryPolicy'>): typeof fetch {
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
        // Replaying a committed deletion would replace its cleanup error with a 404.
        const code = await response
          .clone()
          .json()
          .then(codeOf, () => undefined);
        if (code === 'deletion_cleanup_failed') return response;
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
      void response?.body?.cancel();
    }

    throw new Error('Max retries exceeded');
  };
}
