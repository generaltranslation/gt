import {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { withOverTheAirTranslations } from './overTheAirTranslations';

export type InitializeGTParams = ReactInitializeGTParams & {
  /**
   * On iOS and Android, keeps the bundled translations from loadTranslations
   * and downloads the latest published translations in the background, using
   * the ones that differ from or are missing in the bundle from the next
   * launch. Requires projectId and Hermes. Downloads follow the branch's
   * latest source version: they replace edits made only in local translation
   * files and miss edits made only to an older source version. A downloaded
   * translation that later leaves the CDN stays if it replaced a bundled one.
   */
  overTheAirTranslations?: boolean;
};

export function initializeGT({
  overTheAirTranslations,
  ...config
}: InitializeGTParams): void {
  internalInitializeGTSRA(
    overTheAirTranslations ? withOverTheAirTranslations(config) : config
  );
}
