import {
  API_VERSION,
  ApiError,
  DEFAULT_TIMEOUT_MS,
  processBatches,
  type ErrorCode,
  type ErrorResponse,
  type ApiVersion,
  type BatchOptions,
  type BatchWriteSummary,
} from '@generaltranslation/api';
import {
  resolveCanonicalLocale,
  standardizeLocale,
  type CustomMapping,
} from '@generaltranslation/format';
import { defaultBaseUrl } from '../settings/settingsUrls';
import type {
  GTAccountConfig,
  GTCredentials,
  GTProjectConfig,
} from './clientConfig';

/** @internal What the management API clients of one `GeneralTranslation` share. */
export type ApiClientSettings = GTCredentials & {
  baseUrl: string;
  timeoutMs: number;
};

/** @internal Resolves the management base URL and timeout, once, in the constructor of a class that builds API clients. */
export function resolveApiClientSettings({
  projectId: _projectId,
  localeConfig: _localeConfig,
  baseUrl,
  ...credentials
}: GTProjectConfig | GTAccountConfig): ApiClientSettings {
  return {
    ...credentials,
    baseUrl: baseUrl || defaultBaseUrl,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };
}

/**
 * @internal
 * Canonical operations type-require gt-api-version per call, and per-call
 * headers override the client's.
 */
export function apiVersionHeaders(): { 'gt-api-version': ApiVersion } {
  return { 'gt-api-version': API_VERSION };
}

/**
 * @internal
 * Mapping resolves aliases; standardization also canonicalizes configured
 * spellings such as en-us before they cross the service boundary.
 */
export function resolveServiceLocale(
  locale: string,
  customMapping: CustomMapping | undefined
): string {
  return standardizeLocale(resolveCanonicalLocale(locale, customMapping));
}

type BatchResults<Result> = {
  summary: BatchWriteSummary;
  results: Result[];
};

/** Why a whole batch failed, in the shape of a failed result; a network failure has no code. */
export type BatchFailure = Pick<ErrorResponse, 'error'> &
  Partial<Pick<ErrorResponse, 'code'>>;

type FailedBatchResult<Result> = Omit<
  Extract<Result, { status: 'failed' }>,
  keyof BatchFailure
> &
  BatchFailure;

/**
 * One result of a batch write: succeeded as the API describes it, or failed
 * with any API error code, or none, because a failed request fails each of its
 * items with the request's error.
 */
export type BatchWriteResult<Result> =
  | Extract<Result, { status: 'succeeded' }>
  | FailedBatchResult<Result>;

/** The API's response to a batch write, with its results as `BatchWriteResult`. */
export type BatchWriteResponse<Response extends { results: unknown[] }> = Omit<
  Response,
  'results'
> & { results: BatchWriteResult<Response['results'][number]>[] };

function batchFailure(reason: unknown): BatchFailure {
  // Like a failed result the API sends, the code may be newer than the generated ErrorCode.
  const code =
    reason instanceof ApiError
      ? (reason.code as ErrorCode | undefined)
      : undefined;
  return {
    error: reason instanceof Error ? reason.message : String(reason),
    ...(code && { code }),
  };
}

/**
 * @internal
 * Sends `items` in batches of at most `batchSize` that fit a request body,
 * measured by `byteLength`, concurrently unless `parallel` is false; summaries
 * add up and results keep request order. The
 * API saves the batches that succeed, so when only some batches fail, each
 * item of a failed batch is reported through `failed(item, failure)`; the
 * error is thrown only when every batch fails.
 */
export async function writeInBatches<Item, Result>(
  items: readonly Item[],
  batchSize: number,
  write: (batch: Item[]) => Promise<BatchResults<Result>>,
  failed: (item: Item, failure: BatchFailure) => FailedBatchResult<Result>[],
  options: Pick<BatchOptions<Item>, 'byteLength' | 'parallel'> = {}
): Promise<BatchResults<Result | FailedBatchResult<Result>>> {
  const settled = await processBatches(
    items,
    async (batch) => [
      await write(batch).then(
        (response) => ({ response }),
        (reason: unknown) => ({ batch, reason })
      ),
    ],
    { batchSize, ...options }
  );
  const rejected = settled.flatMap((outcome) =>
    'reason' in outcome ? [outcome] : []
  );
  const [firstRejected] = rejected;
  if (firstRejected && rejected.length === settled.length) {
    throw firstRejected.reason;
  }
  const responses = settled.map(
    (outcome): BatchResults<Result | FailedBatchResult<Result>> => {
      if ('response' in outcome) return outcome.response;
      const failure = batchFailure(outcome.reason);
      const results = outcome.batch.flatMap((item) => failed(item, failure));
      return {
        summary: {
          total: results.length,
          succeeded: 0,
          failed: results.length,
        },
        results,
      };
    }
  );
  const total = (key: keyof BatchWriteSummary) =>
    responses.reduce((sum, response) => sum + response.summary[key], 0);
  return {
    summary: {
      total: total('total'),
      succeeded: total('succeeded'),
      failed: total('failed'),
    },
    results: responses.flatMap((response) => response.results),
  };
}
