import {
  SelfLoadingGTProvider,
  type ConditionStorage,
  type SelfLoadingGTProviderProps,
} from '@generaltranslation/react-core/components';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { readNativeLocales } from '../utils/getLocale';
import { nativeStoreGet, nativeStoreSet } from '../utils/nativeStore';

export type GTProviderProps = SelfLoadingGTProviderProps;

/**
 * Provides GT to the components below it. It loads each locale's translations
 * itself and changes locale in place, as gt-react's provider does without
 * `translations`: both are react-core's SelfLoadingGTProvider.
 */
export function GTProvider({ fallback, ...props }: GTProviderProps) {
  return (
    <SelfLoadingGTProvider
      {...props}
      fallback={fallback ?? <DefaultLoadingFallback />}
      storage={nativeStorage}
    />
  );
}

/** What the user chose is kept in native storage, under the names the web's cookies have. */
const nativeStorage: ConditionStorage = {
  readLocale: readNativeLocales,
  get: (name) => nativeStoreGet(name) ?? undefined,
  set: nativeStoreSet,
};

function DefaultLoadingFallback() {
  return (
    <View style={styles.loadingContainer}>
      <ActivityIndicator />
    </View>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
