import { defineConfig } from '@sanity/pkg-utils';

export default defineConfig({
  dist: 'dist',
  tsconfig: 'tsconfig.dist.json',

  strictOptions: {
    noSanityUiPeerDependency: 'off',
    noSanityIconsPeerDependency: 'off',
  },

  // Remove this block to enable strict export validation
  tsdoc: {
    rules: {
      'ae-incompatible-release-tags': 'off',
      'ae-internal-missing-underscore': 'off',
      'ae-missing-release-tag': 'off',
    },
  },
});
