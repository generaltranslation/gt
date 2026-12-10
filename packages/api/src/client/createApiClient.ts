import { createClient as createGeneratedClient } from '../generated/client';
import type { Client } from '../generated/client';
import { API_VERSION } from '../transport/apiVersion';
import { ApiError } from '../transport/errors';
import { createRetryingFetch } from '../transport/retry';
import {
  createCompressingFetch,
  createTimeoutFetch,
  resolveTransportOptions,
} from '../transport/transport';
import type { TransportOptions } from '../transport/transport';
import {
  createUserTokenFetch,
  type UserTokenProvider,
} from '../transport/userToken';

export type ApiClientConfig = Partial<TransportOptions> & {
  apiKey?: string;
  baseUrl: string;
  /**
   * Gzips request bodies of 32 KiB or more. Defaults to true; set false
   * when a custom fetch or proxy must read plain request bodies.
   */
  compression?: boolean;
  userTokenProvider?: UserTokenProvider;
};

export function createApiClient(config: ApiClientConfig): Client {
  const headers = new Headers({
    'gt-api-version': API_VERSION,
  });
  if (config.apiKey) headers.set('Authorization', `Bearer ${config.apiKey}`);

  const { fetch, retryPolicy, timeoutMs } = resolveTransportOptions(config);
  const transportFetch = createRetryingFetch({
    // Timeout applies per attempt, inside the retry loop.
    fetch: createTimeoutFetch({ fetch, timeoutMs }),
    retryPolicy,
  });

  const authFetch =
    config.apiKey || !config.userTokenProvider
      ? transportFetch
      : createUserTokenFetch(transportFetch, config.userTokenProvider);

  const client = createGeneratedClient({
    baseUrl: config.baseUrl,
    // Outermost, so retries and the 401 refresh resend the compressed bytes.
    fetch:
      config.compression === false
        ? authFetch
        : createCompressingFetch(authFetch),
    headers,
  });
  // Only thrown errors change; `{ data, error }` results keep the decoded body.
  // `response` is undefined when fetch itself throws (timeout, abort, network),
  // and ok when a success body fails to decode. The generated client passes the
  // call's own options here, so a client-wide throwOnError comes from getConfig().
  client.interceptors.error.use((error, response, _request, options) =>
    (options.throwOnError ?? client.getConfig().throwOnError) &&
    response &&
    !response.ok
      ? ApiError.fromResponse(error, response)
      : error
  );
  return client;
}
