import { StoredConditionStore } from '@generaltranslation/react-core/components';
import { readNativeLocales } from '../utils/getLocale';
import { nativeStoreGet, nativeStoreSet } from '../utils/nativeStore';

/** The condition store of a native app: it keeps what the user chose in native storage. */
export class NativeConditionStore extends StoredConditionStore {
  protected readLocale(name: string) {
    return readNativeLocales(name);
  }

  protected read(name: string) {
    return nativeStoreGet(name) ?? undefined;
  }

  protected write(name: string, value: string) {
    nativeStoreSet(name, value);
  }
}
