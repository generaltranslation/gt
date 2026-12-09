import type { LocaleProperties } from '@generaltranslation/format';
import {
  AdditionalOptions,
  SourceObjectOptions,
  TransformOption,
} from '../../types/index.js';
import { exitSync } from '../../console/logging.js';
import { logger } from '../../console/logger.js';
import {
  findMatchingItemArray,
  findMatchingItemObject,
  generateSourceObjectPointers,
  getIdentifyingLocaleProperty,
  getSourceObjectOptionsArray,
  validateJsonSchema,
} from './utils.js';
import {
  getConfiguredLocaleProperties,
  replaceLocalePlaceholders,
} from '../utils.js';
import { resolveCanonicalLocale } from '../../utils/api.js';
import {
  applyStructuralTransforms,
  unapplyStructuralTransforms,
} from './transformJson.js';
import type { JSONObject, JSONValue } from '../../types/data/json.js';
import { getJSONPathMatches, getJSONPathValues } from './jsonPath.js';
import { getJSONPointerValue, setJSONPointerValue } from './jsonPointer.js';

type ParsedTarget = {
  translatedContent: string;
  targetLocale: string;
  parsedContent: JSONObject;
};

export function mergeJson(
  originalContent: string,
  inputPath: string,
  options: AdditionalOptions,
  targets: {
    translatedContent: string;
    targetLocale: string;
  }[],
  defaultLocale: string,
  localeOrder: string[] = []
): string[] {
  const jsonSchema = validateJsonSchema(options, inputPath);
  if (!jsonSchema) {
    return targets.map((target) => target.translatedContent);
  }

  let originalJson: JSONValue;
  try {
    originalJson = JSON.parse(originalContent);
  } catch {
    logger.error(`Invalid JSON file: ${inputPath}`);
    return exitSync(1);
  }

  const useCanonicalLocaleKeys =
    options?.experimentalCanonicalLocaleKeys ?? false;
  const canonicalDefaultLocale = useCanonicalLocaleKeys
    ? resolveCanonicalLocale(defaultLocale)
    : defaultLocale;
  const canonicalLocaleOrder = useCanonicalLocaleKeys
    ? localeOrder.map((locale) => resolveCanonicalLocale(locale))
    : localeOrder;

  if (jsonSchema.structuralTransform && jsonSchema.composite) {
    applyStructuralTransforms(
      originalJson,
      jsonSchema.structuralTransform,
      jsonSchema.composite
    );
  }

  // Handle include
  if (jsonSchema.include) {
    const output: string[] = [];
    for (const target of targets) {
      // Must clone the original JSON to avoid mutations
      const mergedJson = structuredClone(originalJson);
      const translatedJson = JSON.parse(target.translatedContent) as JSONObject;
      for (const [jsonPointer, translatedValue] of Object.entries(
        translatedJson
      )) {
        try {
          const value = getJSONPointerValue(mergedJson, jsonPointer);
          if (!value) continue;
          setJSONPointerValue(mergedJson, jsonPointer, translatedValue);
        } catch {
          /* empty */
        }
      }
      output.push(JSON.stringify(mergedJson, null, 2));
    }
    return output;
  }

  if (!jsonSchema.composite) {
    logger.error('No composite property found in JSON schema');
    return exitSync(1);
  }

  // Handle composite
  // Create a deep copy of the original JSON to avoid mutations
  const mergedJson = structuredClone(originalJson);

  // Pre-parse all target contents ONCE (avoid re-parsing per pointer)
  const parsedTargets = targets.map((target) => ({
    ...target,
    parsedContent: JSON.parse(target.translatedContent) as JSONObject,
  })) satisfies ParsedTarget[];

  // Create mapping of sourceObjectPointer to SourceObjectOptions
  const sourceObjectPointers = generateSourceObjectPointers(
    jsonSchema.composite,
    originalJson
  );

  // Find the source object
  for (const [
    sourceObjectPointer,
    { sourceObjectValue, sourceObjectOptions },
  ] of Object.entries(sourceObjectPointers)) {
    // Find the source item
    if (sourceObjectOptions.type === 'array') {
      // Validate type
      if (!Array.isArray(sourceObjectValue)) {
        logger.error(
          `Source object value is not an array at path: ${sourceObjectPointer}`
        );
        return exitSync(1);
      }

      // Get source item for default locale
      const matchingDefaultLocaleItems = findMatchingItemArray(
        canonicalDefaultLocale,
        sourceObjectOptions,
        sourceObjectPointer,
        sourceObjectValue
      );
      if (!Object.keys(matchingDefaultLocaleItems).length) {
        logger.warn(
          `Matching sourceItems not found at path: ${sourceObjectPointer}. Check that your JSON file includes the key field. Skipping this target`
        );
        continue;
      }

      const matchingDefaultLocaleItemKeys = new Set(
        Object.keys(matchingDefaultLocaleItems)
      );

      // For each target:
      // 1. Get the target items
      // 2. Track all array indecies to remove (will be overwritten)
      // 3. Merge matchingDefaultLocaleItems and targetItems
      // 4. Validate that the mergedItems is not empty
      // For each target item:
      //   5. Validate that all the array indecies are still present in the source json
      //   6. Override the source item with the translated values
      //   7. Apply additional mutations to the sourceItem
      //   8. Track all items to add
      // 9. Check that items to add is >= items to remove
      // 10. Remove all items for the target locale (they can be identified by the key)
      const indiciesToRemove = new Set<number>();
      const itemsToAdd: JSONValue[] = [];
      for (const target of parsedTargets) {
        let targetItems = target.parsedContent[sourceObjectPointer];
        // 1. Get the target items
        if (!targetItems) {
          // If no translation can be found, a transformation may need to happen still
          targetItems = {};
        }

        // 2. Track all array indecies to remove (will be overwritten)
        const targetItemsToRemove = findMatchingItemArray(
          useCanonicalLocaleKeys
            ? resolveCanonicalLocale(target.targetLocale)
            : target.targetLocale,
          sourceObjectOptions,
          sourceObjectPointer,
          sourceObjectValue
        );
        Object.values(targetItemsToRemove).forEach(({ index }) =>
          indiciesToRemove.add(index)
        );

        // Remap mismatched positional keys to current source positions
        const sourceKeys = [...matchingDefaultLocaleItemKeys];
        const onlySourceKey =
          sourceKeys.length === 1 ? sourceKeys[0] : undefined;
        const remappedTargetItems: Record<string, JSONValue> = {};
        for (const [key, value] of Object.entries(targetItems as JSONObject)) {
          if (matchingDefaultLocaleItemKeys.has(key)) {
            remappedTargetItems[key] = value;
          } else if (
            onlySourceKey !== undefined &&
            !(onlySourceKey in remappedTargetItems)
          ) {
            remappedTargetItems[onlySourceKey] = value;
          } else {
            logger.warn(
              `Skipping translated item at ${key}: cannot map to source item at path ${sourceObjectPointer}`
            );
          }
        }

        // Merge matchingDefaultLocaleItems and remapped targetItems
        const mergedItems = {
          ...(sourceObjectOptions.transform ? matchingDefaultLocaleItems : {}),
          ...remappedTargetItems,
        };
        // 4. Validate that the mergedItems is not empty
        if (Object.keys(mergedItems).length === 0) {
          logger.warn(
            `Translated JSON for locale: ${target.targetLocale} does not have a valid sourceObjectPointer: ${sourceObjectPointer}. Skipping this target`
          );
          continue;
        }

        for (const [sourceItemPointer, targetItem] of Object.entries(
          mergedItems
        )) {
          // 5. Validate that all the array indecies are still present in the source json
          if (!matchingDefaultLocaleItemKeys.has(sourceItemPointer)) {
            logger.warn(
              `Skipping translated item at ${sourceItemPointer}: not present in source json at path ${sourceObjectPointer}`
            );
            continue;
          }

          const defaultLocaleItem =
            matchingDefaultLocaleItems[sourceItemPointer];
          if (!defaultLocaleItem) continue;

          // 6. Override the source item with the translated values
          const {
            sourceItem: defaultLocaleSourceItem,
            keyPointer: defaultLocaleKeyPointer,
          } = defaultLocaleItem;
          const mutatedSourceItem = structuredClone(defaultLocaleSourceItem);
          const { identifyingLocaleProperty: targetLocaleKeyProperty } =
            getSourceObjectOptionsArray(
              useCanonicalLocaleKeys
                ? resolveCanonicalLocale(target.targetLocale)
                : target.targetLocale,
              sourceObjectPointer,
              sourceObjectOptions
            );
          setJSONPointerValue(
            mutatedSourceItem,
            defaultLocaleKeyPointer,
            targetLocaleKeyProperty
          );
          omitProperties(mutatedSourceItem, sourceObjectOptions.omitProperties);
          for (const [
            translatedKeyJsonPointer,
            translatedValue,
          ] of Object.entries((targetItem || {}) as JSONObject)) {
            const valueToSet =
              useCanonicalLocaleKeys &&
              defaultLocaleKeyPointer &&
              translatedKeyJsonPointer === defaultLocaleKeyPointer
                ? targetLocaleKeyProperty
                : translatedValue;
            try {
              const value = getJSONPointerValue(
                mutatedSourceItem,
                translatedKeyJsonPointer
              );
              if (!value) continue;
              setJSONPointerValue(
                mutatedSourceItem,
                translatedKeyJsonPointer,
                valueToSet
              );
            } catch {
              /* empty */
            }
          }

          // 7. Apply additional mutations to the sourceItem
          applyTransformations(
            mutatedSourceItem,
            sourceObjectOptions.transform,
            target.targetLocale,
            defaultLocale
          );

          itemsToAdd.push(mutatedSourceItem);
        }
      }

      // 8. Check that items to add is >= items to remove
      if (itemsToAdd.length < indiciesToRemove.size) {
        logger.warn(
          `Items to add (${itemsToAdd.length}) is less than items to remove (${indiciesToRemove.size}) at path: ${sourceObjectPointer}. Some translated items may have been skipped.`
        );
      }

      // 9. Remove all items for the target locale (they can be identified by the key)
      const filteredSourceObjectValue = sourceObjectValue.filter(
        (_, index: number) => !indiciesToRemove.has(index)
      );

      // 10. Add all items to the original JSON
      filteredSourceObjectValue.push(...itemsToAdd);

      setJSONPointerValue(
        mergedJson,
        sourceObjectPointer,
        sortByLocaleOrder(
          filteredSourceObjectValue,
          sourceObjectOptions,
          canonicalLocaleOrder,
          sourceObjectPointer,
          canonicalDefaultLocale
        )
      );
    } else {
      // Validate type
      if (typeof sourceObjectValue !== 'object' || sourceObjectValue === null) {
        logger.error(
          `Source object value is not an object at path: ${sourceObjectPointer}`
        );
        return exitSync(1);
      }
      const sourceObjectRecord = sourceObjectValue as JSONObject;
      // Validate localeProperty
      const matchingDefaultLocaleItem = findMatchingItemObject(
        canonicalDefaultLocale,
        sourceObjectPointer,
        sourceObjectOptions,
        sourceObjectRecord
      );
      // Validate source item exists
      if (!matchingDefaultLocaleItem.sourceItem) {
        logger.error(
          `Source item not found at path: ${sourceObjectPointer}. You must specify a source item where its key matches the default locale`
        );
        return exitSync(1);
      }
      const { sourceItem: defaultLocaleSourceItem } = matchingDefaultLocaleItem;

      // For each target:
      // 1. Get the target items
      // 2. Find the source item for the target locale
      // 3. Merge the target items with the source item
      // 4. Validate that the mergedItems is not empty
      // 5. Override the source item with the translated values
      // 6. Apply additional mutations to the sourceItem
      // 7. Merge the source item with the original JSON (if the source item is not a new item)
      for (const target of parsedTargets) {
        // 1. Get the target items
        let targetItems = target.parsedContent[sourceObjectPointer];
        if (targetItems == null) {
          targetItems = {};
        }

        // 2. Find the source item for the target locale
        const matchingTargetItem = findMatchingItemObject(
          useCanonicalLocaleKeys
            ? resolveCanonicalLocale(target.targetLocale)
            : target.targetLocale,
          sourceObjectPointer,
          sourceObjectOptions,
          sourceObjectRecord
        );
        const mutateSourceItemKey = matchingTargetItem.keyParentProperty;

        // If the source item is a string, use the translated string directly
        if (typeof defaultLocaleSourceItem === 'string') {
          if (typeof targetItems === 'string') {
            sourceObjectRecord[mutateSourceItemKey] = targetItems;
          }
          // If no translation found, leave the locale slot unchanged
          continue;
        }

        // If the target locale has a matching source item, use it to mutate the source item
        // Otherwise, fallback to the default locale source item
        const mutateSourceItem = structuredClone(defaultLocaleSourceItem);
        omitProperties(mutateSourceItem, sourceObjectOptions.omitProperties);

        // 3. Merge the target items with the source item (if there are transformations to perform)
        const mergedItems: Record<string, JSONValue> = {
          ...(sourceObjectOptions.transform
            ? (defaultLocaleSourceItem as JSONObject)
            : {}),
          ...(targetItems as JSONObject),
        };

        // 4. Validate that the mergedItems is not empty
        if (Object.keys(mergedItems).length === 0) {
          logger.warn(
            `Translated JSON for locale: ${target.targetLocale} does not have a valid sourceObjectPointer: ${sourceObjectPointer}. Skipping this target`
          );
          continue;
        }

        // 5. Override the source item with the translated values
        for (const [
          translatedKeyJsonPointer,
          translatedValue,
        ] of Object.entries(mergedItems || {})) {
          try {
            const value = getJSONPointerValue(
              mutateSourceItem,
              translatedKeyJsonPointer
            );
            if (!value) continue;
            setJSONPointerValue(
              mutateSourceItem,
              translatedKeyJsonPointer,
              translatedValue
            );
          } catch {
            /* empty */
          }
        }
        // 6. Apply additional mutations to the sourceItem
        applyTransformations(
          mutateSourceItem,
          sourceObjectOptions.transform,
          target.targetLocale,
          defaultLocale
        );

        // 7. Merge the source item with the original JSON
        sourceObjectRecord[mutateSourceItemKey] = mutateSourceItem;
      }
      setJSONPointerValue(mergedJson, sourceObjectPointer, sourceObjectValue);
    }
  }
  if (jsonSchema.structuralTransform && jsonSchema.composite) {
    unapplyStructuralTransforms(
      mergedJson,
      jsonSchema.structuralTransform,
      jsonSchema.composite
    );
  }

  return [JSON.stringify(mergedJson, null, 2)];
}

function sortByLocaleOrder(
  items: JSONValue[],
  sourceObjectOptions: SourceObjectOptions,
  localeOrder: string[],
  sourceObjectPointer: string,
  defaultLocale: string
): JSONValue[] {
  const sortMode = sourceObjectOptions.experimentalSort;
  if (!sortMode || !sourceObjectOptions.key) {
    return items;
  }

  const itemsWithLocale = items.map((item) => {
    let localeValue: string | undefined;
    try {
      const values = getJSONPathValues(item, sourceObjectOptions.key as string);
      const value = values?.[0];
      if (typeof value === 'string') {
        localeValue = value;
      }
    } catch {
      /* empty */
    }
    return { item, localeValue };
  });

  if (sortMode === 'locales') {
    if (!localeOrder.length) {
      return items;
    }

    const orderedLocaleList = [
      defaultLocale,
      ...localeOrder.filter((locale) => locale !== defaultLocale),
    ];
    const localeOrderValues = orderedLocaleList.map((locale) =>
      getIdentifyingLocaleProperty(
        locale,
        sourceObjectPointer,
        sourceObjectOptions
      )
    );

    const orderedItems: JSONValue[] = [];
    let remainingItems = itemsWithLocale;

    for (const localeValue of localeOrderValues) {
      for (const entry of remainingItems) {
        if (entry.localeValue === localeValue) {
          orderedItems.push(entry.item);
        }
      }
      remainingItems = remainingItems.filter(
        (entry) => entry.localeValue !== localeValue
      );
    }

    remainingItems.forEach((entry) => orderedItems.push(entry.item));

    return orderedItems;
  }

  if (sortMode === 'localesAlphabetical') {
    const defaultLocaleValue = getIdentifyingLocaleProperty(
      defaultLocale,
      sourceObjectPointer,
      sourceObjectOptions
    );

    const defaultItems: typeof itemsWithLocale = [];
    const sortableItems: typeof itemsWithLocale = [];
    const remainingItems: typeof itemsWithLocale = [];

    for (const entry of itemsWithLocale) {
      if (entry.localeValue === defaultLocaleValue) {
        defaultItems.push(entry);
        continue;
      }
      if (entry.localeValue) {
        sortableItems.push(entry);
        continue;
      }
      remainingItems.push(entry);
    }

    sortableItems.sort((a, b) => {
      if (!a.localeValue || !b.localeValue) {
        return 0;
      }
      return a.localeValue.localeCompare(b.localeValue);
    });

    return [...defaultItems, ...sortableItems, ...remainingItems].map(
      (entry) => entry.item
    );
  }

  return items;
}

/**
 * Remove top-level properties from a generated non-default-locale entry
 * (e.g. Mintlify's `default: true` flag, which is only valid on one entry)
 */
function omitProperties(
  item: JSONValue,
  properties: string[] | undefined
): void {
  if (!properties?.length) return;
  if (!item || typeof item !== 'object' || Array.isArray(item)) return;
  for (const property of properties) {
    delete (item as JSONObject)[property];
  }
}

/**
 * Apply transformations to the sourceItem in-place
 * @param sourceItem - The source item to apply transformations to
 * @param transform - The transformations to apply
 * @param targetLocale - The target locale
 * @param defaultLocale - The default locale
 */
export function applyTransformations(
  sourceItem: JSONValue,
  transform: SourceObjectOptions['transform'],
  targetLocale: string,
  defaultLocale: string
): void {
  if (!transform) return;

  const targetLocaleProperties = getConfiguredLocaleProperties(targetLocale);
  const defaultLocaleProperties = getConfiguredLocaleProperties(defaultLocale);

  for (const [transformPath, transformOptions] of Object.entries(transform)) {
    if (
      !transformOptions.replace ||
      typeof transformOptions.replace !== 'string'
    ) {
      continue;
    }
    const results = getJSONPathMatches(sourceItem, transformPath);
    if (!results || results.length === 0) {
      continue;
    }
    results.forEach((result) => {
      if (typeof result.value !== 'string') {
        return;
      }
      result.value = transformValue(
        result.value,
        transformOptions,
        targetLocaleProperties,
        defaultLocaleProperties
      );

      // Update the actual sourceItem using JSONPointer
      setJSONPointerValue(sourceItem, result.pointer, result.value);
    });
  }
}

/**
 * Apply one transform to a string value. Locale placeholders in `replace`
 * take the target locale's properties; those in `match` take the default
 * locale's. Without `match`, the value is replaced outright.
 */
export function transformValue(
  value: string,
  transformOptions: TransformOption,
  targetLocaleProperties: LocaleProperties,
  defaultLocaleProperties: LocaleProperties
): string {
  const replaceString = replaceLocalePlaceholders(
    transformOptions.replace,
    targetLocaleProperties
  );
  if (!transformOptions.match || typeof transformOptions.match !== 'string') {
    return replaceString;
  }
  const matchString = replaceLocalePlaceholders(
    transformOptions.match,
    defaultLocaleProperties
  );
  return value.replace(new RegExp(matchString, 'g'), replaceString);
}
