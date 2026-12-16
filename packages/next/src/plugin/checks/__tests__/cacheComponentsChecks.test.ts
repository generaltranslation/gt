import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NextConfig } from 'next';
import { cacheComponentsChecks } from '../cacheComponentsChecks';
import { cacheComponentsMissingGetLocaleWarning } from '../../../errors/cacheComponents';
import type { RequestFunctionPaths } from '../../../config-dir/utils/resolveRequestFunctionPaths';

function runCacheComponentsChecks({
  nextConfig = {},
  requestFunctionPaths = {},
}: {
  nextConfig?: NextConfig;
  requestFunctionPaths?: RequestFunctionPaths;
} = {}) {
  cacheComponentsChecks({
    nextConfig,
    requestFunctionPaths,
    localTranslationsEnabled: true,
    localDictionaryEnabled: false,
  });
}

describe('cacheComponentsChecks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [{}, [[cacheComponentsMissingGetLocaleWarning]]],
    [{ getLocale: './getLocale.ts' }, []],
  ] as const)(
    'warns about a missing custom getLocale when cacheComponents is enabled (%o)',
    (requestFunctionPaths, warnings) => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      runCacheComponentsChecks({
        nextConfig: { cacheComponents: true },
        requestFunctionPaths,
      });

      expect(warnSpy.mock.calls).toEqual(warnings);
    }
  );
});
