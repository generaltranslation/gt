import path from 'node:path';
import type { GTCompilerOptions } from 'generaltranslation';
import type { NextConfig } from 'next';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';
import { nodeRequire } from '../../plugin/nodeCompat';

type Rules = NonNullable<NonNullable<NextConfig['turbopack']>['rules']>;

export function segmentRules(
  { turbopack, pageExtensions }: NextConfig,
  config: string | undefined,
  { disableBuildChecks, logLevel }: GTCompilerOptions
): Rules {
  const rules = turbopack?.rules ?? {};
  if (pageExtensions && [...pageExtensions].sort().join() !== 'js,jsx,ts,tsx') {
    throw new Error(
      createGtNextPluginDiagnostic({
        severity: 'Error',
        whatHappened:
          'GTSegment extraction requires the default pageExtensions',
        fix: 'Use the default JavaScript and TypeScript extensions or disable experimentalSplitTranslations',
      })
    );
  }
  let loader: string;
  try {
    loader = nodeRequire.resolve('gt/next/segment-loader', {
      paths: [process.cwd()],
    });
  } catch {
    throw new Error(
      createGtNextPluginDiagnostic({
        severity: 'Error',
        whatHappened:
          'experimentalSplitTranslations could not find gt/next/segment-loader',
        fix: 'Install the matching version of gt as a development dependency of the Next.js app',
      })
    );
  }

  const warn =
    !disableBuildChecks && logLevel !== 'silent' && logLevel !== 'error';
  const added: Rules = {
    '{layout,page}.{js,jsx,ts,tsx}': {
      condition: {
        all: [{ not: 'browser' }, { content: /experimentalScope/ }],
      },
      loaders: [{ loader, options: { warn } }],
    },
    'gt-segment-catalogs.{js,mjs}': {
      condition: {
        all: [
          { not: 'browser' },
          { path: /\/dist\/provider\/gt-segment-catalogs\.m?js$/ },
        ],
      },
      loaders: [
        {
          loader,
          options: {
            catalogs: true,
            ...(config && { config: path.resolve(config) }),
          },
        },
      ],
    },
  };
  for (const key of Object.keys(added)) {
    const prior = rules[key];
    if (prior) added[key] = [prior, added[key]!].flat();
  }
  return { ...rules, ...added };
}
