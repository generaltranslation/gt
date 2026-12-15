import type { NextConfig } from 'next';
import { withGTConfig } from 'gt-next/config';
import { getTurbopackRoot } from '../next/turbopackRoot';

const segments = process.env.CHECK_SEGMENTS === '1';
const nextConfig: NextConfig = {
  ...(segments && { cacheComponents: true, partialPrefetching: true }),
  turbopack: {
    root: getTurbopackRoot(import.meta.url),
  },
};

export default withGTConfig(nextConfig, {
  ...(segments && {
    experimentalSplitTranslations: 'segments',
    getLocalePath: './getSegmentLocale.ts',
  }),
});
