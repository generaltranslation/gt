import { initializeI18nConfig } from './i18nConfig';
import {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from './initializeGTSRA';
import { setTranslationsSnapshotLoader } from '../translations-snapshot/singleton-operations';

/** Only development browsers need the cache for hot reload. */
export function initializeBrowserI18n(config: ReactInitializeGTParams): void {
  if (process.env.NODE_ENV === 'production') {
    initializeI18nConfig(config, 'server-render');
    setTranslationsSnapshotLoader(config);
  } else {
    internalInitializeGTSRA(config);
  }
}
