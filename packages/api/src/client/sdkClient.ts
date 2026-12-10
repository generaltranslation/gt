import { ApiError } from '../transport/errors';

// The generated SDK imports `Client`, `ClientMeta`, `Options`, `RequestResult`
// and `TDataShape` from this file (`openapi-ts.config.ts` points it here), and
// calls `client.<method>({ url, ...options, headers })`. Every operation of the
// API sends and receives JSON.

/** What a generated request type holds for one operation. */
export interface TDataShape {
  body?: unknown;
  headers?: unknown;
  path?: unknown;
  query?: unknown;
  url: string;
}

/** Extended by declaration merging to type the `meta` option of SDK calls. */
// oxlint-disable-next-line typescript/no-empty-object-type -- An interface so that a consumer can add to it.
export interface ClientMeta {}

type Method = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';

type RequestOptions<ThrowOnError extends boolean = boolean> = {
  /** A plain value is sent as JSON; a string, bytes or a stream is sent as it is. */
  body?: unknown;
  /** Added to the client's headers. A `null` value removes the client's header. */
  headers?: HeadersInit | Record<string, unknown>;
  method: Method | 'HEAD' | 'OPTIONS';
  /**
   * `'stream'` leaves the response body unread, whatever the status: `data` is
   * the body of a success, and `response` holds the rest.
   *
   * @default 'json'
   */
  parseAs?: 'json' | 'stream';
  path?: Record<string, unknown>;
  query?: Record<string, unknown>;
  signal?: AbortSignal | null;
  /**
   * Throw an `ApiError` for a response that gives no data, where the result
   * would hold `error`. A request that gets no response throws either way's
   * own error.
   *
   * @default false
   */
  throwOnError?: ThrowOnError;
  url: string;
};

export type Options<
  TData extends TDataShape = TDataShape,
  ThrowOnError extends boolean = boolean,
  // The SDK passes the response type here; `RequestResult` carries it instead.
  _TResponse = unknown,
> = Omit<
  RequestOptions<ThrowOnError>,
  'body' | 'method' | 'path' | 'query' | 'url'
> &
  ([TData] extends [never] ? unknown : Omit<TData, 'url'>);

// The generated types map each status to its body; a result holds the body.
type ValueOf<T> = T extends Record<string, unknown> ? T[keyof T] : T;

export type RequestResult<
  TData = unknown,
  TError = unknown,
  ThrowOnError extends boolean = boolean,
> = Promise<
  ThrowOnError extends true
    ? { data: ValueOf<TData>; request: Request; response: Response }
    : (
        | { data: ValueOf<TData>; error: undefined }
        | { data: undefined; error: ValueOf<TError> }
      ) & {
        /** Absent when building the request failed. */
        request?: Request;
        /** Absent when the request got no response. */
        response?: Response;
      }
>;

type RequestFn = <
  TData = unknown,
  TError = unknown,
  ThrowOnError extends boolean = false,
>(
  options: RequestOptions<ThrowOnError>
) => RequestResult<TData, TError, ThrowOnError>;

type MethodFn = <
  TData = unknown,
  TError = unknown,
  ThrowOnError extends boolean = false,
>(
  options: Omit<RequestOptions<ThrowOnError>, 'method'>
) => RequestResult<TData, TError, ThrowOnError>;

export type Client = {
  delete: MethodFn;
  get: MethodFn;
  patch: MethodFn;
  post: MethodFn;
  put: MethodFn;
  request: RequestFn;
};

export type SdkClientConfig = {
  baseUrl: string;
  /** Sends the request: timeout, retry, credentials and compression are its concern. */
  fetch: typeof fetch;
  /** Sent with every request. */
  headers: Headers;
};

function buildUrl(
  baseUrl: string,
  { path = {}, query = {}, url }: RequestOptions
): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    // An array is sent as the repeated parameter the API reads it from.
    for (const item of Array.isArray(value) ? value : [value]) {
      search.append(name, String(item));
    }
  }
  const pathname = url.replace(/\{(\w+)\}/g, (_, name: string) =>
    encodeURIComponent(String(path[name]))
  );
  const queryString = search.toString();
  return (
    (baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl) +
    pathname +
    (queryString && `?${queryString}`)
  );
}

function buildHeaders(
  clientHeaders: Headers,
  requestHeaders: RequestOptions['headers'] = {}
): Headers {
  const headers = new Headers(clientHeaders);
  const entries =
    requestHeaders instanceof Headers || Array.isArray(requestHeaders)
      ? new Headers(requestHeaders)
      : Object.entries(requestHeaders);
  for (const [name, value] of entries) {
    if (value === null) headers.delete(name);
    else if (value !== undefined) headers.set(name, String(value));
  }
  return headers;
}

const isRawBody = (body: unknown): body is BodyInit =>
  typeof body === 'string' ||
  body instanceof ArrayBuffer ||
  ArrayBuffer.isView(body) ||
  body instanceof Blob ||
  body instanceof ReadableStream;

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  // Some servers answer 200 or 204 with no body at all.
  if (!text) return response.ok ? {} : text;
  try {
    return JSON.parse(text);
  } catch (error) {
    // A failed response can be a gateway's plain-text or HTML page.
    if (!response.ok) return text;
    throw error;
  }
}

/** A client for the generated SDK functions: one JSON request per call over `config.fetch`. */
export function createSdkClient(config: SdkClientConfig): Client {
  // The conditional result type is checked where a call names `ThrowOnError`, not in this body.
  const request = (async (options: RequestOptions) => {
    let sent: Request | undefined;
    let response: Response | undefined;
    let error: unknown;
    try {
      const headers = buildHeaders(config.headers, options.headers);
      if (options.body === undefined) headers.delete('Content-Type');
      // The API reads JSON; a raw body is taken to be JSON unless the call says otherwise.
      else if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      sent = new Request(buildUrl(config.baseUrl, options), {
        method: options.method,
        headers,
        body:
          options.body === undefined || isRawBody(options.body)
            ? options.body
            : JSON.stringify(options.body),
        signal: options.signal,
      });
      response = await config.fetch(sent);
      if (options.parseAs !== 'stream') {
        const body = await readBody(response);
        if (response.ok) {
          return { data: body, error: undefined, request: sent, response };
        }
        error = body;
      } else if (response.ok) {
        const data = response.body;
        return { data, error: undefined, request: sent, response };
      }
    } catch (thrown) {
      // No response: a network failure, a timeout or an abort keeps its own error.
      if (options.throwOnError && !response) throw thrown;
      error = thrown;
    }
    if (options.throwOnError && response) {
      throw ApiError.fromResponse(error, response);
    }
    return { data: undefined, error, request: sent, response };
  }) as RequestFn;

  const method =
    (name: Method): MethodFn =>
    (options) =>
      request({ ...options, method: name });

  return {
    delete: method('DELETE'),
    get: method('GET'),
    patch: method('PATCH'),
    post: method('POST'),
    put: method('PUT'),
    request,
  };
}
