import type { NextConfig } from 'next';
import { withGTConfig } from 'gt-next/config';
import { getTurbopackRoot } from '../next/turbopackRoot';

const nextConfig: NextConfig = {
  distDir: '.next-no-routing',
  turbopack: {
    root: getTurbopackRoot(import.meta.url),
  },
};

export default withGTConfig(nextConfig, {
  experimentalTranslationsInHtml:
    process.env.GT_TEST_TRANSLATIONS_IN_HTML === '1',
});
