import type { NextConfig } from 'next';
import { withGTConfig } from 'gt-next/config';
import { getTurbopackRoot } from '../next/turbopackRoot';

const nextConfig: NextConfig = {
  turbopack: {
    root: getTurbopackRoot(import.meta.url),
  },
};

// scripts/check.mjs sets CHECK_COMPILER, CHECK_SPLIT and CHECK_HOIST_THRESHOLD
// to build with experimentalSplitTranslations, which needs a compiler.
const compiler = process.env.CHECK_COMPILER;
const hoistThreshold = Number(process.env.CHECK_HOIST_THRESHOLD);

export default withGTConfig(nextConfig, {
  ...((compiler === 'swc' || compiler === 'babel') && {
    experimentalCompilerOptions: { type: compiler },
  }),
  experimentalSplitTranslations:
    process.env.CHECK_SPLIT === 'true' &&
    (hoistThreshold ? { hoistThreshold } : true),
});
