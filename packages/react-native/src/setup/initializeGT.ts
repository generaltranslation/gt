import {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { withOverTheAirTranslations } from './overTheAirTranslations';

export type InitializeGTParams = ReactInitializeGTParams & {
  /**
   * On iOS and Android, downloads the branch's published translations in the
   * background and applies those that differ from the bundle from the next
   * launch, which needs projectId and a native rebuild.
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
