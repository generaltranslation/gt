import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getI18nConfig } from 'gt-i18n/internal';
import { useLocale } from '../condition-store';
import { useTranslationConditions } from '../utils';

vi.mock('gt-i18n/internal', () => ({
  getI18nConfig: vi.fn(),
}));

vi.mock('../condition-store', () => ({
  useLocale: vi.fn(),
}));

describe('useTranslationConditions', () => {
  const getLocale = vi.fn();
  const requiresTranslation = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    getLocale.mockReturnValue('fr');
    requiresTranslation.mockReturnValue(true);
    vi.mocked(useLocale).mockImplementation(getLocale);
    vi.mocked(getI18nConfig).mockReturnValue({
      requiresTranslation,
    } as ReturnType<typeof getI18nConfig>);
  });

  it('reads the locale once and derives whether translation is required', () => {
    expect(useTranslationConditions({})).toEqual({
      locale: 'fr',
      shouldTranslate: true,
    });
    expect(getLocale).toHaveBeenCalledTimes(1);
    expect(requiresTranslation).toHaveBeenCalledOnce();
    expect(requiresTranslation).toHaveBeenCalledWith({ locale: 'fr' });
  });
});
