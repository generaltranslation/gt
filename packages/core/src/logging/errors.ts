import { createDiagnosticMessage } from './diagnostics';

const GT_SOURCE = 'GT';

export const noTargetLocaleProvidedError = createDiagnosticMessage({
  source: GT_SOURCE,
  severity: 'Error',
  whatHappened: 'Cannot translate without a target locale',
  fix: 'Pass the target locale to `translate()` or `translateMany()`',
});

export const noSourceLocaleProvidedError = createDiagnosticMessage({
  source: GT_SOURCE,
  severity: 'Error',
  whatHappened: 'Cannot translate without a source locale',
  why: 'no language is assumed for the text',
  fix: 'Set `localeConfig.defaultLocale` when you create the instance, or pass `sourceLocale` to `translate()` or `translateMany()`',
});

export const noScopeIdProvidedError = (scope: 'project' | 'org') =>
  createDiagnosticMessage({
    source: GT_SOURCE,
    severity: 'Error',
    whatHappened: `The ${scope === 'org' ? 'organization' : 'project'} ID must be a non-empty string`,
    fix: `Pass the ${scope === 'org' ? 'organization' : 'project'} ID`,
  });

export const projectKeyWithoutProjectIdError = createDiagnosticMessage({
  source: GT_SOURCE,
  severity: 'Error',
  whatHappened: 'A project API key needs a project ID',
  fix: 'Pass `projectId` to `new GeneralTranslation()` with this key, or use an organization key or user token for account operations',
});
