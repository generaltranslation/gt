import type { ErrorCode } from '../generated/types.gen';
import { rateLimitDelayMs } from './transport';

export class ApiError extends Error {
  public status: number;
  /**
   * The API's machine-readable cause. Absent when the body has none, such as a
   * gateway error page. New codes may appear: fall back to `status` for codes
   * you do not recognize.
   */
  public code?: ErrorCode | (string & {});
  /** For a 429, how long the API asked the client to wait before trying again. */
  public retryAfterMs?: number;
  /** The created project's ID when the API could not queue indexing. */
  public projectId?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }

  /** Builds the error for a failed response from its decoded body. */
  static fromResponse(body: unknown, response: Response): ApiError {
    // `||`: an empty text body gives ''.
    // statusText is empty for HTTP/2 and many proxies, so end with the code.
    const message =
      messageOf(body, response) ||
      response.statusText ||
      `HTTP ${response.status}`;
    const error = new ApiError(message, response.status, codeOf(body));
    if (
      error.code === 'project_created_indexing_failed' &&
      typeof body === 'object' &&
      body !== null &&
      'projectId' in body &&
      typeof body.projectId === 'string' &&
      body.projectId.trim()
    ) {
      error.projectId = body.projectId;
    }
    if (response.status === 429) {
      error.retryAfterMs = rateLimitDelayMs(response);
    }
    return error;
  }
}

const transientStatuses = new Set([408, 423, 425, 429, 500, 502, 503, 504]);

/**
 * Whether an API failure may clear if the same read is tried again later.
 * It does not mean the request is safe to replay: never retry a write on this alone.
 * @param error - Caught value to inspect.
 */
export function isTransientApiError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.code !== 'deletion_cleanup_failed' &&
    error.code !== 'project_created_indexing_failed' &&
    transientStatuses.has(error.status)
  );
}

// API errors are `{ error, code }`; gateways and proxies can answer in plain text.
// An HTML body is an error page, not a message.
function messageOf(body: unknown, response: Response): string | undefined {
  if (typeof body === 'string') {
    const contentType = response.headers.get('content-type') ?? '';
    return /^text\/html/i.test(contentType) ? undefined : body;
  }
  if (typeof body === 'object' && body !== null && 'error' in body) {
    return typeof body.error === 'string' ? body.error : undefined;
  }
  return undefined;
}

export function codeOf(body: unknown): string | undefined {
  if (typeof body === 'object' && body !== null && 'code' in body) {
    return typeof body.code === 'string' ? body.code : undefined;
  }
  return undefined;
}
