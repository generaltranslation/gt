import { getRuntimeEnvironment } from 'gt-i18n/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { keepsOneUsersLocale } from '../../condition-store/conditionStorage';
import {
  getReadonlyConditionStore,
  isReadonlyConditionStoreInitialized,
} from '../../condition-store/singleton-operations';
import { getI18nConfig } from '../../setup/i18nConfig';

// t and m read the locale when they are called, so they are for a setup whose
// condition store holds the one locale of the program at any time: an app set
// up with initializeGTSPA(), or a browser or native app whose initializeGT()
// created its store. On a server the locale belongs to a request, which the
// getters read.
export const isSpa = () =>
  getI18nConfig().getRenderStrategy() === 'SPA' ||
  (isReadonlyConditionStoreInitialized() &&
    keepsOneUsersLocale(getReadonlyConditionStore()));

export function reportServerRenderedUse({
  name,
  fix,
  message,
}: {
  name: 't' | 'm';
  fix: string;
  message?: string;
}): void {
  const development = getRuntimeEnvironment() === 'development';
  const diagnostic = createDiagnosticMessage({
    source: '@generaltranslation/react-core',
    severity: 'Error',
    whatHappened: `${name}() is only available where one condition store keeps the locale, as in the browser or in a native app`,
    fix,
    wayOut: development ? undefined : 'The source message was rendered',
    details: message === undefined ? undefined : `Message: "${message}"`,
  });
  if (development) throw new Error(diagnostic);
  console.error(diagnostic);
}
