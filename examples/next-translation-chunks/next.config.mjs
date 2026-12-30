import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import { withGTConfig } from 'gt-next/config';
import { withTranslationChunks } from 'gt-next/experimental/config';

export default function nextConfig(phase) {
  const config = withGTConfig({});
  if (phase !== PHASE_PRODUCTION_BUILD) return config;
  return withTranslationChunks(config, {
    manifestPath: '.gt/manifest.json',
    autoInject: true,
  });
}
