import type {
  TranslateContentData,
  TranslateContentResponse,
} from '../generated/types.gen';
import { API_VERSION } from '../transport/apiVersion';
import { ApiError } from '../transport/errors';
import {
  createCompressingFetch,
  createTimeoutFetch,
} from '../transport/transport';
import {
  createUserTokenFetch,
  type UserTokenProvider,
} from '../transport/userToken';

export type FetchTranslateContentOptions = {
  apiKey?: string;
  userTokenProvider?: UserTokenProvider;
  baseUrl: string;
  timeoutMs: number;
  fetch?: typeof fetch;
  projectId: string;
  body: TranslateContentData['body'];
};

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : text;
  } catch {
    // A gateway's plain-text or HTML error page.
    return text;
  }
}

/**
 * The generated `translateContent` as one `fetch` call: the request a client
 * from `createApiClient` with `retryPolicy: 'none'` sends, and the `ApiError`
 * it throws. It loads none of the generated client, which keeps that out of
 * the bundles that translate at run time.
 */
export async function fetchTranslateContent({
  apiKey,
  userTokenProvider,
  baseUrl,
  timeoutMs,
  fetch: fetchImplementation = globalThis.fetch,
  projectId,
  body,
}: FetchTranslateContentOptions): Promise<TranslateContentResponse> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'gt-api-version': API_VERSION,
  });
  if (apiKey) headers.set('Authorization', `Bearer ${apiKey}`);

  const timeoutFetch = createTimeoutFetch({
    fetch: fetchImplementation,
    timeoutMs,
  });
  const send = createCompressingFetch(
    apiKey || !userTokenProvider
      ? timeoutFetch
      : createUserTokenFetch(timeoutFetch, userTokenProvider)
  );

  // One trailing slash is dropped, as the generated client does for the same `baseUrl`.
  const base = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  const response = await send(
    `${base}/v2/projects/${encodeURIComponent(projectId)}/translate`,
    { method: 'POST', headers, body: JSON.stringify(body) }
  );
  if (!response.ok) {
    // A body that cannot be read still leaves the status and the 429 delay.
    throw ApiError.fromResponse(
      await readBody(response).catch(() => undefined),
      response
    );
  }
  try {
    return (await response.json()) as TranslateContentResponse;
  } catch (error) {
    // A success whose body does not decode is an ApiError with its status, as it is through the generated client.
    throw ApiError.fromResponse(error, response);
  }
}
