import { getRuntimeEnvironment } from 'gt-i18n/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { getI18nConfig } from '../../setup/i18nConfig';

// Only an app set up with initializeGTSPA() knows its locale and has its
// catalog loaded wherever t and m run, module level included. Elsewhere the
// locale belongs to a request, which the getters read, or to a provider, which
// only the hooks read.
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
