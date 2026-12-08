import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  createConditionStoreSingleton,
  type ConditionStoreInterface,
} from 'gt-i18n/internal';

const conditionStoreNotInitializedError = createDiagnosticMessage({
  source: '@generaltranslation/react-core',
  severity: 'Error',
  whatHappened: 'Cannot read GT runtime context before it has been initialized',
  why: 'the internal ConditionStore is unavailable',
  fix: 'Call initializeGT() during setup (gt-next runs this automatically) and add a <GTProvider> at the root of your component tree.',
});

export const {
  getConditionStore,
  setConditionStore,
  isConditionStoreInitialized,
} = createConditionStoreSingleton<ConditionStoreInterface>(
  conditionStoreNotInitializedError
);
