import { createDiagnosticMessage } from 'generaltranslation/internal';
import { createConditionStoreSingleton } from './createConditionStoreSingleton';
import { WritableConditionStore } from './WritableConditionStore';

// Shared translation functions read the condition store of the scope they run in.
export const {
  getScopedConditionStore: getWritableConditionStore,
  setConditionStore: setWritableConditionStore,
} = createConditionStoreSingleton<WritableConditionStore>(
  createDiagnosticMessage({
    source: 'gt-i18n',
    severity: 'Error',
    whatHappened: 'Cannot read the locale before GT has been initialized',
    why: 'the internal ConditionStore singleton is unavailable',
    fix: 'Initialize GT before calling translation functions (e.g. call initializeGT() from your GT framework package).',
  })
);
