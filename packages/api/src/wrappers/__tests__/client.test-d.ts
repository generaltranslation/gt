import { describe, expectTypeOf, it } from 'vitest';

import type { Client } from '../../generated/client';
import type { ApiClientConfig } from '../client';

describe('ApiClientConfig', () => {
  it('has no apiVersion or projectId', () => {
    expectTypeOf<ApiClientConfig>().not.toHaveProperty('apiVersion');
    expectTypeOf<ApiClientConfig>().not.toHaveProperty('projectId');
  });
});

declare const client: Client;

describe('Client', () => {
  it('types server-sent events with the type argument of client.sse calls', () => {
    void client.sse.get<{ value: string }>({
      url: '/events',
      onSseEvent: (event) => {
        expectTypeOf(event.data).toEqualTypeOf<{ value: string }>();
      },
    });
  });
});
