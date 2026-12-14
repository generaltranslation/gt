import {
  internalInitializeGTSRA,
  type ReactInitializeGTParams,
} from '@generaltranslation/react-core/pure';
import { withOverTheAirTranslations } from './overTheAirTranslations';

export type InitializeGTParams = ReactInitializeGTParams & {
  /**
   * On iOS and Android, keeps the bundled translations from loadTranslations
   * and checks the CDN in the background once per launch for each locale it
   * loads, using downloaded translations that differ from or are missing in
   * the bundle from the following launch, including offline. Requires
   * projectId, translations published to the CDN, and a native rebuild.
   * Unchanged translations cost a 304 when the CDN sends an ETag.
   *
   * Downloads follow the newest source version of the _branchId branch, or of
   * the default branch, with published translations for the locale, and
   * replace bundled translations that differ, though after an app update a
   * translation the new bundle changed may stay until those translations next
   * change. A downloaded translation that replaced a bundled one stays after
   * the CDN stops serving it, so publish a replacement to undo it; one that
   * filled a translation missing from the bundle is dropped once a download
   * leaves it out. Pass `!__DEV__` to keep development reloads on local
   * translation files.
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
