import { vite as gtCompiler } from '@generaltranslation/compiler';
import { vite as gtCompilerRelease } from '@generaltranslation/compiler-release';
import gtConfig from '../gt.config.json' with { type: 'json' };

/**
 * Each build of the app. `generated` is the directory of src/generated it
 * builds, `init` the module of src/init that starts it, and `release` builds
 * against the published gt-react instead of the workspace's.
 */
export const variants = {
  // gt-react/unstable t with the compiler, which injects each hash.
  unstable: { generated: 'unstable', init: 'gt', compiler: gtCompiler },
  // The compiler also embeds each translation at its call site, so nothing
  // loads at runtime.
  'unstable-inline': {
    generated: 'unstable',
    init: 'gt-inline',
    compiler: () =>
      gtCompiler({
        gtConfig: {
          ...gtConfig,
          files: {
            gt: {
              output: 'src/generated/unstable/_gt/[locale].json',
              inlineTranslations: { locales: gtConfig.locales },
            },
          },
        },
      }),
  },
  // Without the compiler, t hashes each message when it renders, as it does
  // in a Next.js app: gt-next's SWC plugin injects no hash for these.
  'unstable-nohash': { generated: 'unstable', init: 'gt' },
  // useGT() and <T> of the published gt-react.
  stable: {
    generated: 'stable',
    init: 'gt',
    compiler: gtCompilerRelease,
    release: true,
  },
  // Precomputed strings: the least a render can cost.
  floor: { generated: 'floor', init: 'floor' },
};
