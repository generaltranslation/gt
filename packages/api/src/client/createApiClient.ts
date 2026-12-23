import { createRetryingFetch } from '../transport/retry';
import {
  createTimeoutFetch,
  resolveTransportOptions,
} from '../transport/transport';
import type { TransportOptions } from '../transport/transport';
import {
  createClientOverFetch,
  type ApiClientCredentials,
} from './createDirectApiClient';
import type { Client } from './sdkClient';

export type ApiClientConfig = Partial<TransportOptions> & ApiClientCredentials;

export function createApiClient(config: ApiClientConfig): Client {
  const { fetch, retryPolicy, timeoutMs } = resolveTransportOptions(config);
  return createClientOverFetch(
    config,
    createRetryingFetch({
      // Timeout applies per attempt, inside the retry loop.
      fetch: createTimeoutFetch({ fetch, timeoutMs }),
      retryPolicy,
      timeoutMs,
    })
  );
}
