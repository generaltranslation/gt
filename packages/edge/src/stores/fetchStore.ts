import { INTERNAL_FETCH_HEADER } from '../core/constants.js';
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

export class FetchAssetStore implements AssetStore {
  readonly #origin: string;
  readonly #fetch: typeof fetch;
  readonly #headers: Record<string, string>;
  readonly #retries: number;
  readonly #retryDelayMs: number;

  constructor(options: FetchAssetStoreOptions) {
    this.#origin = options.origin.replace(/\/+$/, '');
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#retries = Math.max(0, Math.floor(options.retries ?? DEFAULT_RETRIES));
    this.#retryDelayMs = Math.max(
      0,
      options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS
    );
    const headers: Record<string, string> = { ...options.headers };
    if (options.internalSecret) {
      headers[options.internalHeader ?? INTERNAL_FETCH_HEADER] =
        options.internalSecret;
    }
    this.#headers = headers;
  }

  async getChunk(path: string): Promise<AssetBody | null> {
    return this.#getBody(path);
  }

  async getHeader(path: string): Promise<string | null> {
    return this.getText(path);
  }

  async getDocument(path: string): Promise<AssetBody | null> {
    return this.#getBody(path);
  }

  async getText(path: string): Promise<string | null> {
    const response = await this.#request(path);
    return response ? response.text() : null;
  }

  async #getBody(path: string): Promise<AssetBody | null> {
    const response = await this.#request(path);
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

  async #request(path: string): Promise<Response | null> {
    const url = `${this.#origin}${path.startsWith('/') ? path : `/${path}`}`;
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.#retries; attempt++) {
      if (attempt > 0) await delay(this.#retryDelayMs);
      let response: Response;
      try {
        response = await this.#fetch(url, {
          method: 'GET',
          headers: this.#headers,
          redirect: 'follow',
        });
      } catch (error) {
        lastError = error;
        continue;
      }
      if (response.status === 404 || response.status === 410) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      if (response.ok) return response;
      await response.body?.cancel().catch(() => undefined);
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
