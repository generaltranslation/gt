import { INTERNAL_FETCH_HEADER } from '../core/constants.js';
import { isHtmlContentType } from '../core/contentType.js';
import { stripTrailingSlashes } from '../core/slashes.js';
import type { AssetBody, AssetStore } from '../core/types.js';

export type FetchAssetStoreOptions = {
  origin: string;
  fetch?: typeof fetch;
  internalSecret?: string;
  internalHeader?: string;
  retries?: number;
  retryDelayMs?: number;
  headers?: Record<string, string>;
};

const DEFAULT_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 50;
const MAX_REDIRECTS = 5;
const ORIGIN_SCOPED_HEADERS = [
  'authorization',
  'proxy-authorization',
  'cookie',
] as const;

class FetchAssetStoreError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status: number | undefined, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'FetchAssetStoreError';
    this.status = status;
  }
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientStatus(status: number): boolean {
  return status >= 500 && status <= 599;
}

function isRedirectStatus(status: number): boolean {
  return (
    status === 301 ||
    status === 302 ||
    status === 303 ||
    status === 307 ||
    status === 308
  );
}

function cancelResponse(response: Response): Promise<void> {
  return response.body?.cancel().catch(() => undefined) ?? Promise.resolve();
}

export class FetchAssetStore implements AssetStore {
  readonly #origin: string;
  readonly #fetch: typeof fetch;
  readonly #headers: Record<string, string>;
  readonly #crossOriginHeaders: Record<string, string>;
  readonly #followManually: boolean;
  readonly #retries: number;
  readonly #retryDelayMs: number;

  constructor(options: FetchAssetStoreOptions) {
    this.#origin = stripTrailingSlashes(options.origin);
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#retries = Math.max(0, Math.floor(options.retries ?? DEFAULT_RETRIES));
    this.#retryDelayMs = Math.max(
      0,
      options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS
    );
    const headers: Record<string, string> = { ...options.headers };
    this.#followManually = Boolean(options.internalSecret);
    const strippedOnCrossOrigin = new Set<string>(ORIGIN_SCOPED_HEADERS);
    if (options.internalSecret) {
      const name = (
        options.internalHeader ?? INTERNAL_FETCH_HEADER
      ).toLowerCase();
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === name) delete headers[key];
      }
      headers[name] = options.internalSecret;
      strippedOnCrossOrigin.add(name);
    }
    this.#headers = headers;
    this.#crossOriginHeaders = Object.fromEntries(
      Object.entries(headers).filter(
        ([key]) => !strippedOnCrossOrigin.has(key.toLowerCase())
      )
    );
  }

  async getChunk(path: string): Promise<AssetBody | null> {
    return this.#getBody(path, false);
  }

  async getHeader(path: string): Promise<string | null> {
    return this.getText(path);
  }

  async getDocument(path: string): Promise<AssetBody | null> {
    return this.#getBody(path, true);
  }

  async getText(path: string): Promise<string | null> {
    const response = await this.#request(path, false);
    return response ? response.text() : null;
  }

  async #getBody(path: string, allowHtml: boolean): Promise<AssetBody | null> {
    const response = await this.#request(path, allowHtml);
    if (!response) return null;
    if (!response.body) {
      return { body: new Response(new Uint8Array(0)).body!, size: 0 };
    }
    const body: AssetBody = { body: response.body };
    const contentType = response.headers.get('content-type');
    if (contentType) body.contentType = contentType;
    const etag = response.headers.get('etag');
    if (etag) body.etag = etag;
    const length = response.headers.get('content-length');
    if (length !== null && /^\d+$/.test(length)) body.size = Number(length);
    return body;
  }

  async #fetchFollowing(url: string): Promise<Response> {
    if (!this.#followManually) {
      return this.#fetch(url, {
        method: 'GET',
        headers: this.#headers,
        redirect: 'follow',
      });
    }
    const origin = new URL(this.#origin).origin;
    let target = new URL(url);
    for (let redirects = 0; ; redirects++) {
      const response = await this.#fetch(target.href, {
        method: 'GET',
        headers:
          target.origin === origin ? this.#headers : this.#crossOriginHeaders,
        redirect: 'manual',
      });
      const location = response.headers.get('location');
      if (
        !isRedirectStatus(response.status) ||
        location === null ||
        redirects >= MAX_REDIRECTS
      ) {
        return response;
      }
      await cancelResponse(response);
      target = new URL(location, target);
    }
  }

  async #request(path: string, allowHtml: boolean): Promise<Response | null> {
    const url = `${this.#origin}${path.startsWith('/') ? path : `/${path}`}`;
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.#retries; attempt++) {
      if (attempt > 0) await delay(this.#retryDelayMs);
      let response: Response;
      try {
        response = await this.#fetchFollowing(url);
      } catch (error) {
        lastError = error;
        continue;
      }
      if (response.status === 404 || response.status === 410) {
        await cancelResponse(response);
        return null;
      }
      if (response.ok) {
        if (
          allowHtml ||
          !isHtmlContentType(response.headers.get('content-type'))
        ) {
          return response;
        }
        await cancelResponse(response);
        return null;
      }
      await cancelResponse(response);
      if (!isTransientStatus(response.status)) {
        throw new FetchAssetStoreError(
          `Fetching ${path} failed with status ${response.status}.`,
          response.status
        );
      }
      lastError = new FetchAssetStoreError(
        `Fetching ${path} failed with status ${response.status}.`,
        response.status
      );
    }
    throw lastError instanceof FetchAssetStoreError
      ? lastError
      : new FetchAssetStoreError(
          `Fetching ${path} failed.`,
          undefined,
          lastError
        );
  }
}
