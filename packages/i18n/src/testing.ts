import { isI18nConfigInitialized } from './i18n-config/singleton-operations';
import { initializeGTForTesting as initializeGT } from './setup/initializeGTForTesting';

// Only where nothing is set up: another copy of this entry, or gt-react/testing, may have set up a catalog.
if (!isI18nConfigInitialized()) void initializeGT();

// The names below replace the ones this re-exports: local exports come first.
export * from './index';
export { initializeGT };
export type { InitializeGTForTestingParams as InitializeGTParams } from './setup/initializeGTForTesting';
