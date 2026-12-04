import {
  SelfLoadingGTProvider,
  type SelfLoadingGTProviderProps,
} from '@generaltranslation/react-core/components';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

export type GTProviderProps = SelfLoadingGTProviderProps;

/**
 * Provides GT to the components below it. It loads each locale's translations
 * itself and changes locale in place, following the condition store that
 * `initializeGT()` created.
 */
export function GTProvider({ fallback, ...props }: GTProviderProps) {
  return (
    <SelfLoadingGTProvider
      {...props}
      fallback={fallback ?? <DefaultLoadingFallback />}
    />
  );
}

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
