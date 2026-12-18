import { defaultRuntimeApiUrl } from 'generaltranslation/internal';

/**
 * Runtime API translation type
 * - gt: use the default runtime API URL {@link defaultRuntimeApiUrl}
 * - custom: use a custom runtime API URL
 * - disabled: no runtime API translation
 */
export type TranslationApiType = 'gt' | 'custom' | 'disabled';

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
    return 'gt';
  } else if (params.runtimeUrl && !usesDefaultRuntimeUrl) {
    return 'custom';
  } else {
    return 'disabled';
  }
}
