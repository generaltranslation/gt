import { createRequire } from 'node:module';
import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import { withGTConfig } from 'gt-next/config';
import { withTranslationChunks } from 'gt-next/experimental/config';

const require = createRequire(import.meta.url);
export default function nextConfig(phase) {
  const app = process.cwd() === import.meta.dirname;
  const nextConfig = {
    turbopack: { root: process.env.FIXTURE_ROOT },
    experimental: { cpus: 2, turbopackFileSystemCacheForBuild: true },
  };
  const config = app
    ? withGTConfig(nextConfig)
    : withGTConfig(nextConfig, {
        config: require.resolve('./gt.config.json'),
        getLocalePath: './getLocale.js',
      });
  if (phase !== PHASE_PRODUCTION_BUILD) return config;
  return withTranslationChunks(config, {
    manifestPath: app
      ? '.gt/manifest.json'
      : require.resolve('./.gt/manifest.json'),
    root: import.meta.dirname,
    sourceDirs: ['app', 'cards/src'],
  });
}
