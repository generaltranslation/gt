import type {
  ErrorCode,
  ModelProvider,
  TranslateContentData,
  TranslateContentResponse,
} from '@generaltranslation/api';
// The entry that reaches one operation and a client without retry, which keeps the rest of the SDK out of the bundles that translate at run time.
import {
  API_VERSION,
  createBatches,
  createDirectApiClient,
  jsonByteLength,
  MAX_REQUEST_BODY_BYTES,
  translateContent,
} from '@generaltranslation/api/internal/runtime';
import type { Content } from '@generaltranslation/format';
import type { TranslateManyResult } from '../types-dir/api/translateMany';
import type { TranslationResult } from '../types-dir/api/translate';
import type { EntryMetadata, TranslateManyEntry } from '../types-dir/api/entry';
import type { GTCredentials } from '../client/clientConfig';
import { hashSource } from '../id/hashSource';

type RuntimeTranslationResult = TranslateContentResponse['results'][number];
type RuntimeRequest = TranslateContentData['body']['requests'][number];
// A request with the hash its result is returned under.
type HashedRequest = [hash: string, request: RuntimeRequest];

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
  const requestsObject: Record<
    string,
    { source: Content; metadata?: EntryMetadata }
  > = {};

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
      metadata: metadata,
    };
  }

  // Translation requests are not retried.
  const client = createDirectApiClient({
    apiKey: call.apiKey,
    userTokenProvider: call.userTokenProvider,
    baseUrl: call.baseUrl,
    timeoutMs: call.timeoutMs,
  });
  const envelope = {
    targetLocale: call.targetLocale,
    sourceLocale: call.sourceLocale,
    metadata: { modelProvider: call.modelProvider },
  } satisfies Omit<TranslateContentData['body'], 'requests'>;
  const groups = createBatches<HashedRequest>(
    Object.entries(requestsObject),
    Infinity,
    MAX_REQUEST_BODY_BYTES - jsonByteLength({ ...envelope, requests: [] }),
    ([, request]) => jsonByteLength(request)
  );
  // The API returns one result per request, in request order. A call with no entries still sends its one request.
  const responses = await Promise.all(
    (groups.length > 0 ? groups : [[]]).map(async (group) => {
      const {
        data: { results },
      } = await translateContent({
        body: {
          ...envelope,
          requests: group.map(([, request]) => request),
        },
        client,
        headers: { 'gt-api-version': API_VERSION },
        path: { projectId: call.projectId },
        throwOnError: true,
      });
      return group.flatMap(([hash], index) => {
        const result = results[index];
        return result ? [[hash, toTranslationResult(result)] as const] : [];
      });
    })
  );
  const response: Record<string, TranslationResult> = Object.fromEntries(
    responses.flat()
  );

  // If input was an array, map the record response back to an array in input order
  if (hashOrder) {
    return hashOrder.map(
      (hash) =>
        response[hash] ?? {
          success: false,
          error: 'No translation returned',
          code: 'internal_error' satisfies ErrorCode,
        }
    );
  }

  // If input was a record, return the record response directly
  return response;
}
