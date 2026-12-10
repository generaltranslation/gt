import { describe, expectTypeOf, it } from 'vitest';

import type { Client } from '../../generated/client';
import type { ApiClientConfig } from '../client';

describe('ApiClientConfig', () => {
  it('has no apiVersion or projectId', () => {
    expectTypeOf<ApiClientConfig>().not.toHaveProperty('apiVersion');
    expectTypeOf<ApiClientConfig>().not.toHaveProperty('projectId');
  });
});

describe('Client', () => {
  it('omits the unused server-sent-events client', () => {
    expectTypeOf<Client['sse']>().toEqualTypeOf<undefined>();
  });
});
