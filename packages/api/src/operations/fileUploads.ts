import type { CreateFileUploadsResponse } from '../generated';
import type { ApiClientConfig } from '../client/createApiClient';
import { ApiError } from '../transport/errors';
import { createRetryingFetch } from '../transport/retry';
import {
  createTimeoutFetch,
  resolveTransportOptions,
} from '../transport/transport';

type PresignedFileUpload = NonNullable<
  CreateFileUploadsResponse['files'][number]['upload']
>;

/**
 * PUTs a file's bytes to a presigned URL from `createFileUploads`. The URL
 * authorizes the request, so `fetch` must not add API credentials. The whole
 * PUT, retries and their backoff included, times out when the URL expires, or
 * after `timeoutMs` when that is sooner.
 *
 * @param upload - Presigned upload target returned by `createFileUploads` or `createAssetUploads`.
 * @param bytes - Raw file bytes (not base64-encoded) to upload.
 * @param options - Optional transport overrides (`fetch`, `retryPolicy`, and `timeoutMs`).
 */
export async function putFileUpload(
  upload: PresignedFileUpload,
  bytes: Uint8Array<ArrayBuffer>,
  options: Pick<ApiClientConfig, 'fetch' | 'retryPolicy' | 'timeoutMs'> = {}
): Promise<void> {
  const { fetch, retryPolicy } = resolveTransportOptions(options);
  const fetchUpload = createTimeoutFetch({
    fetch: createRetryingFetch({ fetch, retryPolicy }),
    timeoutMs: Math.min(
      Math.max(Date.parse(upload.expiresAt) - Date.now(), 0),
      options.timeoutMs ?? Infinity
    ),
  });
  const response = await fetchUpload(upload.url, {
    method: 'PUT',
    headers: upload.headers,
    body: bytes,
  });
  if (!response.ok) {
    throw new ApiError(
      `File upload failed with HTTP ${response.status}`,
      response.status
    );
  }
}
