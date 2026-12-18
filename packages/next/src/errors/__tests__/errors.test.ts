import { describe, expect, it } from 'vitest';
import { createNextI18nConfigMismatchWarning } from '../createErrors';

describe('createNextI18nConfigMismatchWarning', () => {
  it('preserves the Next.js name in the reason clause', () => {
    expect(
      createNextI18nConfigMismatchWarning([
        'defaultLocale: GT has "en"; Next.js has "en-US"',
      ])
    ).toBe(
      'gt-next (plugin) Warning: Next.js internationalized routing does not match the GT config file because Next.js may select a locale that GT is not configured to translate. Use the same defaultLocale and locales values in both configurations. Details: defaultLocale: GT has "en"; Next.js has "en-US".'
    );
  });
});
