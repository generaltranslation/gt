import type { KnipConfig } from 'knip';
import base from './knip.ts';

const config: KnipConfig = {
  ...base,
  // An export still used inside its own file is exported for tests, and is reported once that use is gone.
  ignoreExportsUsedInFile: true,
};

export default config;
