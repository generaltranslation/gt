import { API_VERSION } from '../transport/apiVersion';
import {
  createCompressingFetch,
  createTimeoutFetch,
} from '../transport/transport';
import {
  createUserTokenFetch,
  type UserTokenProvider,
} from '../transport/userToken';
import { createSdkClient, type Client } from './sdkClient';

export type ApiClientCredentials = {
  /** Project or organization API key sent as a Bearer token, subject to its granted permissions. */
  apiKey?: string;
  /** API origin without a trailing slash. Use https://api.gtx.dev for the hosted API. */
  baseUrl: string;
  /**
   * Gzip request bodies of 32 KiB or more. Disable if a proxy or custom fetch needs plain JSON.
   * @defaultValue true
   */
  compression?: boolean;
  userTokenProvider?: UserTokenProvider;
};

/** The client over `transportFetch`, which already carries the timeout and any retry. */
export function createClientOverFetch(
  config: ApiClientCredentials,
  transportFetch: typeof fetch
): Client {
  const headers = new Headers({ 'gt-api-version': API_VERSION });
  if (config.apiKey) headers.set('Authorization', `Bearer ${config.apiKey}`);

  const authFetch =
    config.apiKey || !config.userTokenProvider
      ? transportFetch
      : createUserTokenFetch(transportFetch, config.userTokenProvider);

  return createSdkClient({
    baseUrl: config.baseUrl,
    // Outermost, so retries and the 401 refresh resend the compressed bytes.
    fetch:
      config.compression === false
        ? authFetch
        : createCompressingFetch(authFetch),
    headers,
  });
}

export type DirectApiClientConfig = ApiClientCredentials & {
  fetch?: typeof fetch;
  timeoutMs: number;
};

/**
 * A client that sends each request once: no retry. `createApiClient` with
 * `retryPolicy: 'none'` behaves the same and loads the retry code; this one
 * is for the bundles that translate at run time.
 */
export function createDirectApiClient({
  fetch: fetchImplementation = globalThis.fetch,
  timeoutMs,
  ...config
}: DirectApiClientConfig): Client {
  return createClientOverFetch(
    config,
    createTimeoutFetch({ fetch: fetchImplementation, timeoutMs })
  );
}
