import type {
  TranslateContentData,
  TranslateContentResponse,
} from '../generated/types.gen';
import { API_VERSION } from './apiVersion';
import { createBatches, jsonByteLength, MAX_REQUEST_BODY_BYTES } from './batch';
import { ApiError } from './errors';
import { createCompressingFetch, createTimeoutFetch } from './transport';
import { createUserTokenFetch, type UserTokenProvider } from './userToken';

export type PostTranslateContentOptions = {
  apiKey?: string;
  userTokenProvider?: UserTokenProvider;
  baseUrl: string;
  projectId: string;
  timeoutMs: number;
  envelope: Omit<TranslateContentData['body'], 'requests'>;
  requests: TranslateContentData['body']['requests'];
  fetch?: typeof fetch;
};

type TranslateContentResult = TranslateContentResponse['results'][number];

/**
 * Sends runtime translation requests directly over `fetch`, batched under the
 * API's request size limit, without loading the generated client or retry loop.
 */
export async function postTranslateContent({
  apiKey,
  userTokenProvider,
  baseUrl,
  projectId,
  timeoutMs,
  envelope,
  requests,
  fetch: fetchImplementation = globalThis.fetch,
}: PostTranslateContentOptions): Promise<
  (TranslateContentResult | undefined)[]
> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'gt-api-version': API_VERSION,
  });
  if (apiKey) headers.set('Authorization', `Bearer ${apiKey}`);

  const timeoutFetch = createTimeoutFetch({
    fetch: fetchImplementation,
    timeoutMs,
  });
  const authFetch =
    apiKey || !userTokenProvider
      ? timeoutFetch
      : createUserTokenFetch(timeoutFetch, userTokenProvider);
  const send = createCompressingFetch(authFetch);

  // One trailing slash is dropped, as the generated client does for the same `baseUrl`.
  const base = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  const url = `${base}/v2/projects/${encodeURIComponent(projectId)}/translate`;
  const groups = createBatches(
    requests,
    Infinity,
    MAX_REQUEST_BODY_BYTES - jsonByteLength({ ...envelope, requests: [] }),
    (request) => jsonByteLength(request)
  );

  // The API returns one result per request, in request order. A call with no entries still sends its one request.
  const batches = await Promise.all(
    (groups.length > 0 ? groups : [[]]).map(async (group) => {
      const response = await send(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...envelope, requests: group }),
      });
      if (!response.ok) {
        const text = await response.text();
        let body: unknown = text;
        if (text) {
          try {
            body = JSON.parse(text);
          } catch {
            // Plain-text or HTML error body; ApiError.fromResponse handles strings.
          }
        }
        throw ApiError.fromResponse(body, response);
      }
      const text = await response.text();
      const data = (text ? JSON.parse(text) : {}) as TranslateContentResponse;
      return group.map((_, index) => data.results[index]);
    })
  );
  return batches.flat();
}
