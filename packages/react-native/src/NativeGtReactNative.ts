import type { TurboModule } from 'react-native';
import { Platform, TurboModuleRegistry } from 'react-native';
export interface Spec extends TurboModule {
  multiply(a: number, b: number): number;
  getNativeLocales(): string[];
  nativeStoreGet(key: string): string | null;
  nativeStoreSet(key: string, value: string): void;
  readFile(name: string): string | null;
  writeFile(name: string, contents: string): Promise<void>;
}

// The native module is never registered on web, so resolve to null there instead of throwing at import.
export const GtReactNative: Spec | null =
  Platform.OS === 'web'
    ? null
    : TurboModuleRegistry.getEnforcing<Spec>('GtReactNative');
