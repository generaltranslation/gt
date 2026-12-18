import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockClientConditionStore, mockLoadClientGTParams } = vi.hoisted(() => ({
  mockClientConditionStore: {
    getLocale: vi.fn(() => 'es'),
  },
  mockLoadClientGTParams: vi.fn(async () => ({})),
}));

vi.mock('@generaltranslation/react-core/pure', () => ({
  getConditionStore: () => mockClientConditionStore,
}));

vi.mock('../../setup/translations.client', () => ({
  loadClientGTParams: mockLoadClientGTParams,
}));

vi.mock('gt-i18n/internal', () => ({
  createGT: () => 'gt',
  createMessages: () => 'messages',
}));

import { getGT, getLocale, getMessages } from '../runtime.client';

describe('browser translation functions', () => {
  beforeEach(() => {
    mockLoadClientGTParams.mockClear();
  });

  it('reads conditions from the browser condition store', async () => {
    expect(getLocale()).toBe('es');
    expect(mockLoadClientGTParams).not.toHaveBeenCalled();
    await expect(getGT()).resolves.toBe('gt');
    mockClientConditionStore.getLocale.mockReturnValueOnce('fr');
    await expect(getMessages()).resolves.toBe('messages');

    expect(mockLoadClientGTParams.mock.calls).toEqual([
      [{ locale: 'es' }],
      [{ locale: 'fr' }],
    ]);
  });
});
