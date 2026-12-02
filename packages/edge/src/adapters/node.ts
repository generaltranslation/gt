import { open, readFile, realpath } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Http2ServerRequest, Http2ServerResponse } from 'node:http2';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  MemoryLruCache,
  type MemoryLruCacheOptions,
} from '../caches/caches.js';
import type {
  AssetBody,
  AssetStore,
  CacheStore,
  GTEdgeHandlerOptions,
} from '../core/types.js';
import { stripLeadingSeparators } from '../core/slashes.js';
import { createInternalGTEdgeHandler } from '../handler/handler.js';

export type FsAssetStoreOptions = {
  root: string;
  fallbackRoot?: string;
};

export type NodeHandlerOptions = Omit<
  GTEdgeHandlerOptions,
  'store' | 'cache'
> & {
  root?: string;
  fallbackRoot?: string;
  store?: AssetStore;
  cache?: 'memory' | MemoryLruCacheOptions | CacheStore | false;
};

type NodeRequest = IncomingMessage | Http2ServerRequest;
type NodeResponse = ServerResponse | Http2ServerResponse;

/** The optional `rawTarget` overrides `req.url`, for frameworks that rewrite it (Express mounts). */
export type NodeRequestListener = (
  req: NodeRequest,
  res: NodeResponse,
  rawTarget?: string
) => Promise<boolean>;

const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

const MISSING_FILE_CODES = new Set([
  'ENOENT',
  'ENOTDIR',
  'EISDIR',
  'ELOOP',
  'ENAMETOOLONG',
]);

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    MISSING_FILE_CODES.has(error.code)
  );
}

function isInside(base: string, target: string): boolean {
  return target.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
}

class FsRoot {
  private readonly base: string;
  private realBase: Promise<string> | undefined;

  constructor(root: string) {
    this.base = path.resolve(root);
  }

  private getRealBase(): Promise<string> {
    if (!this.realBase) {
      const pending = realpath(this.base);
      this.realBase = pending;
      pending.catch(() => {
        if (this.realBase === pending) this.realBase = undefined;
      });
    }
    return this.realBase;
  }

  async resolve(assetPath: string): Promise<string | null> {
    if (assetPath.includes('\0')) return null;
    const relative = stripLeadingSeparators(assetPath);
    if (relative === '') return null;
    const candidate = path.resolve(this.base, relative);
    if (!isInside(this.base, candidate)) return null;
    try {
      const [realBase, realTarget] = await Promise.all([
        this.getRealBase(),
        realpath(candidate),
      ]);
      return isInside(realBase, realTarget) ? realTarget : null;
    } catch (error) {
      if (isMissingFileError(error)) return null;
      throw error;
    }
  }
}

function contentTypeFor(filePath: string): string | undefined {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()];
}

async function openAsset(resolved: string): Promise<AssetBody | null> {
  let handle;
  try {
    handle = await open(resolved, 'r');
  } catch (error) {
    if (isMissingFileError(error)) return null;
    throw error;
  }
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) {
      await handle.close();
      return null;
    }
    const body = Readable.toWeb(
      handle.createReadStream()
    ) as unknown as ReadableStream<Uint8Array>;
    return {
      body,
      contentType: contentTypeFor(resolved),
      etag: `"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`,
      size: stats.size,
    };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function readText(resolved: string | null): Promise<string | null> {
  if (resolved === null) return null;
  try {
    return await readFile(resolved, 'utf8');
  } catch (error) {
    if (isMissingFileError(error)) return null;
    throw error;
  }
}

export class FsAssetStore implements AssetStore {
  private readonly root: FsRoot;
  private readonly fallbackRoot: FsRoot | undefined;

  constructor(options: FsAssetStoreOptions) {
    this.root = new FsRoot(options.root);
    this.fallbackRoot =
      options.fallbackRoot === undefined
        ? undefined
        : new FsRoot(options.fallbackRoot);
  }

  async getChunk(assetPath: string): Promise<AssetBody | null> {
    const resolved = await this.root.resolve(assetPath);
    return resolved === null ? null : openAsset(resolved);
  }

  async getDocument(assetPath: string): Promise<AssetBody | null> {
    return this.getChunk(assetPath);
  }

  async getHeader(assetPath: string): Promise<string | null> {
    return readText(await this.root.resolve(assetPath));
  }

  async getText(assetPath: string): Promise<string | null> {
    return readText(await this.root.resolve(assetPath));
  }

  async getFallbackAsset(assetPath: string): Promise<AssetBody | null> {
    if (!this.fallbackRoot) return null;
    const resolved = await this.fallbackRoot.resolve(assetPath);
    return resolved === null ? null : openAsset(resolved);
  }
}

export function createFsAssetStore(options: FsAssetStoreOptions): FsAssetStore {
  return new FsAssetStore(options);
}

function isCacheStore(
  value: MemoryLruCacheOptions | CacheStore
): value is CacheStore {
  return (
    typeof (value as Partial<CacheStore>).match === 'function' &&
    typeof (value as Partial<CacheStore>).put === 'function'
  );
}

function resolveCache(cache: NodeHandlerOptions['cache']): CacheStore | false {
  if (cache === undefined || cache === false) return false;
  if (cache === 'memory') return new MemoryLruCache();
  if (isCacheStore(cache)) return cache;
  return new MemoryLruCache(cache);
}

const HTTP2_FORBIDDEN_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'upgrade',
  'http2-settings',
]);

/** Methods the Fetch `Request` constructor rejects. */
const FORBIDDEN_REQUEST_METHODS = new Set(['CONNECT', 'TRACE', 'TRACK']);

function isHttp2(req: NodeRequest): boolean {
  return req.httpVersionMajor === 2;
}

const HOST_PATTERN =
  /^[A-Za-z0-9.-]+(?::\d{1,5})?$|^\[[0-9A-Fa-f:.]+\](?::\d{1,5})?$/;

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isEncryptedSocket(req: NodeRequest): boolean {
  const socket = req.socket as { encrypted?: boolean } | null | undefined;
  return socket?.encrypted === true;
}

function buildRequestUrl(req: NodeRequest, rawTarget: string): URL | null {
  const scheme =
    firstHeader(req.headers[':scheme']) ??
    (isEncryptedSocket(req) ? 'https' : 'http');
  const hostHeader =
    firstHeader(req.headers[':authority']) ?? firstHeader(req.headers.host);
  const host =
    hostHeader !== undefined && HOST_PATTERN.test(hostHeader)
      ? hostHeader
      : 'localhost';
  const origin = `${scheme === 'https' ? 'https' : 'http'}://${host}`;
  try {
    if (rawTarget.startsWith('/')) return new URL(origin + rawTarget);
    if (/^https?:\/\//i.test(rawTarget)) {
      const absolute = new URL(rawTarget);
      return new URL(origin + absolute.pathname + absolute.search);
    }
    return null;
  } catch {
    return null;
  }
}

function buildHeaders(req: NodeRequest): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || name.startsWith(':')) continue;
    try {
      if (Array.isArray(value)) {
        for (const item of value) headers.append(name, item);
      } else {
        headers.set(name, value);
      }
    } catch {
      // Headers rejects names and values a Node parser accepted; the handler never needs them.
    }
  }
  return headers;
}

function rawTargetPath(rawTarget: string): string {
  if (!/^https?:\/\//i.test(rawTarget)) return rawTarget;
  const pathStart = rawTarget.indexOf('/', rawTarget.indexOf('//') + 2);
  return pathStart === -1 ? '/' : rawTarget.slice(pathStart);
}

type NodeResponseLike = {
  statusCode: number;
  readonly headersSent: boolean;
  readonly writableEnded: boolean;
  readonly destroyed: boolean;
  setHeader(name: string, value: string | readonly string[]): unknown;
  write(chunk: Uint8Array): boolean;
  end(): unknown;
  once(event: 'drain' | 'close' | 'error', listener: () => void): unknown;
  off(event: 'drain' | 'close' | 'error', listener: () => void): unknown;
};

function asResponseLike(res: NodeResponse): NodeResponseLike {
  return res as unknown as NodeResponseLike;
}

function waitForDrain(res: NodeResponseLike): Promise<boolean> {
  return new Promise((resolve) => {
    const onDrain = () => {
      cleanup();
      resolve(true);
    };
    const onClose = () => {
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      res.off('error', onClose);
    };
    res.once('drain', onDrain);
    res.once('close', onClose);
    res.once('error', onClose);
  });
}

async function writeResponse(
  response: Response,
  res: NodeResponseLike,
  isHttp2: boolean,
  isHead: boolean
): Promise<void> {
  res.statusCode = response.status;
  const setCookies = response.headers.getSetCookie();
  for (const [name, value] of response.headers) {
    if (name === 'set-cookie') continue;
    if (isHttp2 && HTTP2_FORBIDDEN_HEADERS.has(name)) continue;
    res.setHeader(name, value);
  }
  if (setCookies.length > 0) res.setHeader('set-cookie', setCookies);

  const body = response.body;
  const noBody =
    isHead ||
    response.status === 204 ||
    response.status === 304 ||
    (response.status >= 100 && response.status < 200);
  if (!body || noBody) {
    if (body) await body.cancel().catch(() => undefined);
    res.end();
    return;
  }

  const reader = body.getReader();
  let aborted = false;
  const onAbort = () => {
    aborted = true;
    reader.cancel().catch(() => undefined);
  };
  res.once('close', onAbort);
  res.once('error', onAbort);
  try {
    for (;;) {
      if (aborted || res.destroyed) {
        await reader.cancel().catch(() => undefined);
        return;
      }
      const { done, value } = await reader.read();
      if (aborted) return;
      if (done) break;
      if (!res.write(value) && !(await waitForDrain(res))) {
        await reader.cancel().catch(() => undefined);
        return;
      }
    }
  } finally {
    res.off('close', onAbort);
    res.off('error', onAbort);
    reader.releaseLock();
  }
  res.end();
}

export type InternalNodeHandleOptions = {
  rawTarget?: string;
  rewriteResponse?: (response: Response) => Response;
};

export function createInternalNodeHandler(
  options: NodeHandlerOptions
): (
  req: NodeRequest,
  res: NodeResponse,
  handleOptions?: InternalNodeHandleOptions
) => Promise<boolean> {
  const { root, fallbackRoot, store, cache, ...handlerOptions } = options;
  let resolvedStore = store;
  if (!resolvedStore) {
    if (root === undefined) {
      throw new Error(
        'gt-edge (node): createNodeHandler needs a `root` directory or a `store`.'
      );
    }
    resolvedStore = createFsAssetStore({ root, fallbackRoot });
  }
  const handler = createInternalGTEdgeHandler({
    ...handlerOptions,
    store: resolvedStore,
    cache: resolveCache(cache),
  });

  return async (req, res, handleOptions = {}) => {
    const rawTarget = handleOptions.rawTarget ?? req.url ?? '/';
    const url = buildRequestUrl(req, rawTarget);
    if (!url) return false;
    const method = (req.method ?? 'GET').toUpperCase();
    if (FORBIDDEN_REQUEST_METHODS.has(method)) {
      const rejection = await handler.rejectPrivateTarget(
        url,
        rawTargetPath(rawTarget)
      );
      if (!rejection) return false;
      await writeResponse(rejection, asResponseLike(res), isHttp2(req), false);
      return true;
    }
    const request = new Request(url, {
      method,
      headers: buildHeaders(req),
    });
    const response = await handler.handle(request, {
      rawTarget: rawTargetPath(rawTarget),
    });
    if (!response) return false;
    await writeResponse(
      handleOptions.rewriteResponse?.(response) ?? response,
      asResponseLike(res),
      isHttp2(req),
      method === 'HEAD'
    );
    return true;
  };
}

export function createNodeHandler(
  options: NodeHandlerOptions
): NodeRequestListener {
  const handle = createInternalNodeHandler(options);
  return (req, res, rawTarget) => handle(req, res, { rawTarget });
}

function failResponse(res: NodeResponse): void {
  const target = asResponseLike(res);
  if (target.writableEnded || target.destroyed) return;
  if (target.headersSent) {
    res.destroy();
    return;
  }
  target.statusCode = 500;
  target.setHeader('content-type', 'text/plain; charset=utf-8');
  target.setHeader('cache-control', 'no-store');
  target.end();
}

export function createNodeListener(
  options: NodeHandlerOptions,
  fallback?: (req: NodeRequest, res: NodeResponse) => void
): (req: NodeRequest, res: NodeResponse) => void {
  const handle = createNodeHandler(options);
  return (req, res) => {
    handle(req, res).then(
      (handled) => {
        if (handled) return;
        if (fallback) {
          fallback(req, res);
          return;
        }
        const target = asResponseLike(res);
        target.statusCode = 404;
        target.setHeader('content-type', 'text/plain; charset=utf-8');
        target.end();
      },
      (error: unknown) => {
        try {
          options.hooks?.onError?.(error, undefined);
        } catch {
          // An observational hook must never keep the 500 from being sent.
        }
        failResponse(res);
      }
    );
  };
}
