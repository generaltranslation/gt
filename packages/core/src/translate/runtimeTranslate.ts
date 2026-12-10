import type {
  ErrorCode,
  ModelProvider,
  TranslateContentData,
  TranslateContentResponse,
} from '@generaltranslation/api';
import { postTranslateContent } from '@generaltranslation/api/internal';
import type { TranslateManyResult } from '../types-dir/api/translateMany';
import type { TranslationResult } from '../types-dir/api/translate';
import type { TranslateManyEntry } from '../types-dir/api/entry';
import type { GTCredentials } from '../client/clientConfig';
import { hashSource } from '../id/hashSource';

type RuntimeTranslationResult = TranslateContentResponse['results'][number];
type RuntimeRequest = TranslateContentData['body']['requests'][number];

const INTERNAL_ERROR_CODE = 'internal_error' satisfies ErrorCode;

// The generated schema types translations as JsonValue; the service returns
// the content type matching each entry's dataFormat.
function toTranslationResult(
  result: RuntimeTranslationResult
): TranslationResult {
  const { status, ...rest } = result;
  return { ...rest, success: status === 'succeeded' } as TranslationResult;
}

/**
 * @internal
 * One runtime translation call, as `GTRuntime` resolved it from the call's
 * options and its own configuration. The locales are service locales.
 */
export type RuntimeTranslateCall = GTCredentials & {
  projectId: string;
  baseUrl: string;
  targetLocale: string;
  sourceLocale: string;
  modelProvider: ModelProvider | undefined;
  timeoutMs: number;
};

/**
 * @internal
 * Translates entries for a `GTRuntime`, in as many requests as the API's
 * request size limit needs.
 */
export function translateEntries<Entries extends TranslateManyEntry[]>(
  call: RuntimeTranslateCall,
  requests: [...Entries]
): Promise<{ [Index in keyof Entries]: TranslationResult }>;
export function translateEntries(
  call: RuntimeTranslateCall,
  requests: TranslateManyEntry[] | Record<string, TranslateManyEntry>
): Promise<TranslateManyResult | Record<string, TranslationResult>>;
export async function translateEntries(
  call: RuntimeTranslateCall,
  requests: TranslateManyEntry[] | Record<string, TranslateManyEntry>
): Promise<TranslateManyResult | Record<string, TranslationResult>> {
  const isArray = Array.isArray(requests);

  // normalize and map from requests to requests record
  const hashOrder: string[] | undefined = isArray ? [] : undefined;
  const requestsObject: Record<string, RuntimeRequest> = {};

  const entries: [string | undefined, TranslateManyEntry][] = isArray
    ? requests.map((r) => [undefined, r])
    : Object.entries(requests);

  for (const [key, request] of entries) {
    const normalized =
      typeof request === 'string' ? { source: request } : request;
    const { source, metadata } = normalized;
    const hash =
      key ??
      metadata?.hash ??
      hashSource({
        source,
        ...(metadata?.context && { context: metadata.context }),
        ...(metadata?.maxChars != null && { maxChars: metadata.maxChars }),
        ...(metadata?.fileFormat && { fileFormat: metadata.fileFormat }),
        dataFormat: metadata?.dataFormat ?? 'STRING',
      });
    hashOrder?.push(hash);
    requestsObject[hash] = {
      source,
      metadata,
    };
  }

  const hashedRequests = Object.entries(requestsObject);
  const results = await postTranslateContent({
    apiKey: call.apiKey,
    userTokenProvider: call.userTokenProvider,
    baseUrl: call.baseUrl,
    projectId: call.projectId,
    timeoutMs: call.timeoutMs,
    envelope: {
      targetLocale: call.targetLocale,
      sourceLocale: call.sourceLocale,
      metadata: { modelProvider: call.modelProvider },
    },
    requests: hashedRequests.map(([, request]) => request),
  });
  const response: Record<string, TranslationResult> = {};
  for (let index = 0; index < hashedRequests.length; index++) {
    const entry = hashedRequests[index];
    const result = results[index];
    if (entry && result) {
      response[entry[0]] = toTranslationResult(result);
    }
  }

  // If input was an array, map the record response back to an array in input order
  if (hashOrder) {
    return hashOrder.map(
      (hash) =>
        response[hash] ?? {
          success: false,
          error: 'No translation returned',
          code: INTERNAL_ERROR_CODE,
        }
    );
  }

  // If input was a record, return the record response directly
  return response;
}
