import {
  assertSafeDictionaryObject,
  cloneDictionaryValue,
  getDictionaryEntry,
  getDictionaryValue,
  getDictionaryValueAtPath,
  isDictionaryValue,
  setDictionaryValueAtPath,
} from './dictionary-helpers';
import { materializeDictionaryValue } from './materialize-dictionary';
import { dedupePending } from '../i18n-cache/translations-manager/utils/dedupePending';
import type {
  Dictionary,
  DictionaryEntry,
  DictionaryKey,
  DictionaryValue,
} from './types';

type DictionaryRuntimeTranslate = (
  key: DictionaryKey,
  sourceEntry: DictionaryEntry
) => Promise<string>;

function cloneDictionaryEntry(entry: DictionaryEntry): DictionaryEntry {
  return {
    entry: entry.entry,
    options: structuredClone(entry.options),
  };
}

export class DictionaryCache {
  private cache: Dictionary;
  private pendingTranslations = new Map<
    DictionaryKey,
    Promise<DictionaryEntry>
  >();
  private pendingMaterializations = new Map<
    DictionaryKey,
    Promise<DictionaryValue>
  >();
  private runtimeTranslate: DictionaryRuntimeTranslate;

  constructor({
    init,
    runtimeTranslate,
  }: {
    init: Dictionary;
    runtimeTranslate: DictionaryRuntimeTranslate;
  }) {
    this.cache = structuredClone(init);
    this.runtimeTranslate = runtimeTranslate;
  }

  public getEntry(key: DictionaryKey): DictionaryEntry | undefined {
    const value = getDictionaryValueAtPath(this.cache, key);
    const entry = getDictionaryEntry(value);
    if (entry === undefined) {
      return undefined;
    }
    return cloneDictionaryEntry(entry);
  }

  public getValue(key: DictionaryKey): DictionaryValue | undefined {
    const value = getDictionaryValueAtPath(this.cache, key);
    if (value === undefined) {
      return undefined;
    }
    return cloneDictionaryValue(value);
  }

  public setValue(key: DictionaryKey, value: DictionaryValue): void {
    setDictionaryValueAtPath(this.cache, key, cloneDictionaryValue(value));
  }

  public getInternalCache(): Dictionary {
    return cloneDictionaryValue(this.cache);
  }

  public update(dictionary: Dictionary): void {
    // Validate the whole snapshot first so a rejected update leaves the cache intact.
    const update = cloneDictionaryValue(dictionary);
    assertSafeDictionaryObject(update);
    mergeDictionary(this.cache, update);
  }

  public async materializeValue(
    key: DictionaryKey,
    sourceValue: DictionaryValue,
    targetValue = getDictionaryValueAtPath(this.cache, key)
  ): Promise<DictionaryValue> {
    return dedupePending(this.pendingMaterializations, key, () =>
      materializeDictionaryValue({
        key,
        sourceValue,
        targetValue,
        translateEntry: async (entryKey, sourceEntry) =>
          getDictionaryValue(
            await this.materializeEntry(entryKey, sourceEntry)
          ),
      }).then((value) => {
        this.setValue(key, value);
        return value;
      })
    );
  }

  public async materializeEntry(
    key: DictionaryKey,
    sourceEntry: DictionaryEntry
  ): Promise<DictionaryEntry> {
    return cloneDictionaryEntry(
      await dedupePending(this.pendingTranslations, key, () =>
        this.runtimeTranslate(key, sourceEntry).then((value) => {
          setDictionaryValueAtPath(this.cache, key, value);
          const entry = getDictionaryEntry(value);
          if (entry === undefined) {
            // Never will happen
            throw new Error(
              'DictionaryCache materializeEntry did not return a DictionaryEntry'
            );
          }
          return cloneDictionaryEntry(entry);
        })
      )
    );
  }
}

function mergeDictionary(target: Dictionary, source: Dictionary): Dictionary {
  for (const [key, value] of Object.entries(source)) {
    const targetValue = Object.prototype.hasOwnProperty.call(target, key)
      ? target[key]
      : undefined;
    if (isDictionaryValue(targetValue) && isDictionaryValue(value)) {
      mergeDictionary(targetValue, value);
    } else {
      Object.defineProperty(target, key, {
        // Build each new branch independently because structuredClone preserves shared references.
        value: isDictionaryValue(value) ? mergeDictionary({}, value) : value,
        configurable: true,
        enumerable: true,
        writable: true,
      });
    }
  }
  return target;
}
