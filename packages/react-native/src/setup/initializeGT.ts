import {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { withOverTheAirTranslations } from './overTheAirTranslations';

export type InitializeGTParams = ReactInitializeGTParams & {
  /**
   * On iOS and Android, keeps the bundled translations from loadTranslations
   * and downloads the latest published translations in the background, using
   * them from the next launch. Requires projectId; with _versionId, unchanged
   * translations cost a 304 instead of a full download.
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
