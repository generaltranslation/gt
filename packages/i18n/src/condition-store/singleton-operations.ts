import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { createConditionStoreSingleton } from './createConditionStoreSingleton';
import type { ConditionStoreInterface } from '../i18n-cache/types';

export const {
  getConditionStore,
  setConditionStore,
  isConditionStoreInitialized,
} = createConditionStoreSingleton<ConditionStoreInterface>(
  createDiagnosticMessage({
    source: 'gt-i18n',
    severity: 'Error',
    whatHappened: 'Cannot read the locale before GT has been initialized',
    why: 'the internal ConditionStore singleton is unavailable',
    fix: 'Initialize GT before calling translation functions (e.g. call initializeGT() from your GT framework package).',
  })
);
