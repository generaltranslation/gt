import { getRuntimeEnvironment } from 'gt-i18n/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { getI18nConfig } from '../../setup/i18nConfig';

// An initializeGTSPA() app reloads to change locale, so what t and m rendered is never out of date. Elsewhere the locale changes in place or belongs to a request.
export const isSpa = () => getI18nConfig().getRenderStrategy() === 'SPA';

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
    whatHappened: `${name}() is only available in an app set up with initializeGTSPA()`,
    fix,
    wayOut: development ? undefined : 'The source message was rendered',
    details: message === undefined ? undefined : `Message: "${message}"`,
  });
  if (development) throw new Error(diagnostic);
  console.error(diagnostic);
}
