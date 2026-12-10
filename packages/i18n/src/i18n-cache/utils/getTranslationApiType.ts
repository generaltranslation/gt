import { defaultRuntimeApiUrl } from 'generaltranslation/internal';

/**
 * Runtime API translation type
 * - GT: use the default runtime API URL {@link defaultRuntimeApiUrl}
 * - CUSTOM: use a custom runtime API URL
 * - DISABLED: no runtime API translation
 */
export const TranslationApiType = {
  GT: 'gt',
  CUSTOM: 'custom',
  DISABLED: 'disabled',
} as const;
export type TranslationApiType =
  (typeof TranslationApiType)[keyof typeof TranslationApiType];

/**
 * Based on the configurtion return the runtime translation type
 * @param params - The parameters to validate
 * @returns The runtime translation type
 */
export function getTranslationApiType(params: {
  projectId?: string;
  apiKey?: string;
  runtimeUrl?: string | null;
}): TranslationApiType {
  const usesDefaultRuntimeUrl =
    params.runtimeUrl === undefined ||
    params.runtimeUrl === defaultRuntimeApiUrl;

  if (usesDefaultRuntimeUrl && params.projectId && params.apiKey) {
    return TranslationApiType.GT;
  } else if (params.runtimeUrl && !usesDefaultRuntimeUrl) {
    return TranslationApiType.CUSTOM;
  } else {
    return TranslationApiType.DISABLED;
  }
}
