import type { NextConfig } from 'next';
import { withGTConfig } from 'gt-next/config';
import { getTurbopackRoot } from '../next/turbopackRoot';

const split = process.env.CHECK_SPLIT;
const nextConfig: NextConfig = {
  // Keep the handwritten routes out of the boolean-mode builds and vice versa.
  ...(split === 'segments' && {
    pageExtensions: ['segments.tsx'],
    cacheComponents: true,
    partialPrefetching: true,
  }),
  turbopack: {
    root: getTurbopackRoot(import.meta.url),
  },
};

// scripts/check.mjs sets CHECK_COMPILER and CHECK_SPLIT to build with
// experimentalSplitTranslations, which needs a compiler.
const compiler = process.env.CHECK_COMPILER;

export default withGTConfig(nextConfig, {
  ...(split === 'segments' && { getLocalePath: './getSegmentLocale.ts' }),
  ...((compiler === 'swc' || compiler === 'babel') && {
    experimentalCompilerOptions: { type: compiler },
  }),
  experimentalSplitTranslations:
    split === 'segments' ? split : split === 'true',
});
