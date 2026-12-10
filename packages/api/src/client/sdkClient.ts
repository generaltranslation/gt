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
  /** A string or bytes is sent as it is. Anything else is sent as JSON, a `Blob` or a stream included. */
  body?: unknown;
  /** Added to the client's headers. A `null` value removes the client's header. */
  headers?: HeadersInit | Record<string, unknown>;
  method: Method | 'HEAD' | 'OPTIONS';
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
    : // A success has no `error` key and a failure no `data` key, so `'error' in result` tells them apart.
      (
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
  /**
   * Sends the request and resolves to the response as it arrived, body unread,
   * whatever its status. Rejects when the request gets no response.
   */
  send: (options: Omit<RequestOptions, 'throwOnError'>) => Promise<Response>;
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
  // A placeholder without a value stays: a raw URL may hold braces of its own.
  const pathname = url.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    path[name] === undefined
      ? placeholder
      : encodeURIComponent(String(path[name]))
  );
  const queryString = search.toString();
  return (
    (baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl) +
    // Without the slash, `v2/orgs` would continue the host name of a base URL that is only an origin.
    (pathname.startsWith('/') ? '' : '/') +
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

// Only types every runtime has: React Native has no global ReadableStream to test against.
const isRawBody = (body: unknown): body is BodyInit =>
  typeof body === 'string' ||
  body instanceof ArrayBuffer ||
  ArrayBuffer.isView(body);

// JSON has no bigint; the API reads one as its decimal digits.
const toJson = (body: unknown) =>
  JSON.stringify(body, (_key, value: unknown) =>
    typeof value === 'bigint' ? value.toString() : value
  );

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  // Some servers answer with no body at all; `{}` keeps `error` truthy for a failed response.
  if (!text) return {};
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
  const buildRequest = (options: RequestOptions): Request => {
    const headers = buildHeaders(config.headers, options.headers);
    if (options.body === undefined) headers.delete('Content-Type');
    // The API reads JSON; a raw body is taken to be JSON unless the call says otherwise.
    else if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return new Request(buildUrl(config.baseUrl, options), {
      method: options.method,
      headers,
      body:
        options.body === undefined || isRawBody(options.body)
          ? options.body
          : toJson(options.body),
      signal: options.signal,
    });
  };

  // The conditional result type is checked where a call names `ThrowOnError`, not in this body.
  const request = (async (options: RequestOptions) => {
    let sent: Request | undefined;
    let response: Response | undefined;
    let error: unknown;
    try {
      sent = buildRequest(options);
      response = await config.fetch(sent);
      const body = await readBody(response);
      if (response.ok) {
        return { data: body, request: sent, response };
      }
      // A failed response whose body is `null` or `false` still gives a truthy error.
      error = body || {};
    } catch (thrown) {
      // No response: a network failure, a timeout or an abort keeps its own error.
      if (options.throwOnError && !response) throw thrown;
      error = thrown;
    }
    if (options.throwOnError && response) {
      throw ApiError.fromResponse(error, response);
    }
    return { error, request: sent, response };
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
    send: async (options) => config.fetch(buildRequest(options)),
  };
}
