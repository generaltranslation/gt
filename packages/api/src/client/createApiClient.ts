import { createRetryingFetch } from '../transport/retry';
import { resolveTransportOptions } from '../transport/transport';
import type { TransportOptions } from '../transport/transport';
import {
  createClientOverFetch,
  type ApiClientCredentials,
} from './createDirectApiClient';
import type { Client } from './sdkClient';

export type ApiClientConfig = Partial<TransportOptions> & ApiClientCredentials;

export function createApiClient(config: ApiClientConfig): Client {
  return createClientOverFetch(
    config,
    createRetryingFetch(resolveTransportOptions(config))
  );
}
