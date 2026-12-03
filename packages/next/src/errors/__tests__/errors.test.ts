import { describe, expect, it } from 'vitest';
import { createWithGTStaticPropsClientError } from '../client';
import {
  createNextI18nConfigMismatchWarning,
  withGTStaticPropsRscError,
} from '../createErrors';
import {
  cacheComponentsMissingLoadTranslationsError,
  createCacheComponentsMissingRequestFunctionsWarning,
} from '../cacheComponents';
import {
  noLocalesCouldBeDeterminedWarning,
  withGTStaticPropsLocaleRoutingError,
} from '../ssg';

describe('withGTStaticProps errors', () => {
  it('provides an actionable browser diagnostic', () => {
    expect(createWithGTStaticPropsClientError()).toBe(
      'gt-next Error: withGTStaticProps() cannot run in the browser because static props are generated on the server by the Pages Router. Export withGTStaticProps() from a Pages Router page module.'
    );
  });

  it('provides an actionable Pages Router locale-routing diagnostic', () => {
    expect(withGTStaticPropsLocaleRoutingError).toBe(
      'gt-next Error: withGTStaticProps() could not determine the statically generated locale because without Pages Router locale routing, Next.js generates only one version of this page. Add i18n locales and defaultLocale to your Next.js configuration.'
    );
  });

  it('provides an actionable React Server Component diagnostic', () => {
    expect(withGTStaticPropsRscError).toBe(
      'gt-next Error: withGTStaticProps() is not available for React Server Components because this helper supports the Pages Router, not the App Router. Use gt-next build-time translation helpers in the App Router, or export withGTStaticProps() from a Pages Router page module.'
    );
  });
});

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

describe('SSG errors', () => {
  it('links the App Router SSG guide when no locale could be determined', () => {
    expect(noLocalesCouldBeDeterminedWarning).toBe(
      'gt-next: No locale could be determined for this request. If you use SSG, configure locale resolution, or gt-next will fall back to the default locale. Learn more: https://generaltranslation.com/docs/react/nextjs/app-router-static-site-generation#no-locale-could-be-determined'
    );
  });
});

describe('Cache Components diagnostics', () => {
  it('says when next build fails without custom getLocale() and getRegion()', () => {
    expect(
      createCacheComponentsMissingRequestFunctionsWarning([
        'getLocale',
        'getRegion',
      ])
    ).toBe(
      'gt-next Warning: cacheComponents is enabled, but custom getLocale() and getRegion() are not configured, so next build fails with "uncached or runtime data during prerendering" when the default functions run outside a <Suspense> boundary because they read request headers or cookies. Add getLocale.ts and getRegion.ts, or configure getLocalePath and getRegionPath. Learn more: https://generaltranslation.com/en-US/docs/react/nextjs/cache-components#request-values'
    );
  });

  it('names only the missing request function', () => {
    expect(
      createCacheComponentsMissingRequestFunctionsWarning(['getRegion'])
    ).toBe(
      'gt-next Warning: cacheComponents is enabled, but custom getRegion() is not configured, so next build fails with "uncached or runtime data during prerendering" when the default function runs outside a <Suspense> boundary because it reads request headers or cookies. Add getRegion.ts, or configure getRegionPath. Learn more: https://generaltranslation.com/en-US/docs/react/nextjs/cache-components#request-values'
    );
  });

  it('gives the reason for the missing loadTranslations() error after "because"', () => {
    expect(cacheComponentsMissingLoadTranslationsError).toBe(
      'gt-next Error: cacheComponents is enabled, but custom loadTranslations() is not configured because gt-next cannot safely use the default remote translation loader with Cache Components. Add a loadTranslations.ts file, or configure loadTranslationsPath, and mark any dynamic loading with "use cache". Learn more: https://generaltranslation.com/en-US/docs/react/nextjs/cache-components#local-translations'
    );
  });

  it('does not join a reason onto the fix with ", or"', () => {
    const messages = [
      createCacheComponentsMissingRequestFunctionsWarning([
        'getLocale',
        'getRegion',
      ]),
      createCacheComponentsMissingRequestFunctionsWarning(['getLocale']),
      cacheComponentsMissingLoadTranslationsError,
    ];

    for (const message of messages) {
      expect(message).not.toMatch(/, or (the default|gt-next|cacheComponents)/);
    }
  });
});
