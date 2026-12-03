import type { GTEdgeHandler } from '../core/types.js';

export type NodeIncomingRequest = {
  method?: string;
  url?: string;
  originalUrl?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: object | null;
};
export type NodeServerResponse = {
  statusCode: number;
  headersSent?: boolean;
  destroyed?: boolean;
  writableEnded?: boolean;
  setHeader(name: string, value: string | string[]): unknown;
  write(chunk: Uint8Array): boolean | unknown;
  end(chunk?: Uint8Array | string): unknown;
  destroy?(error?: Error): unknown;
  once?(event: string, listener: (...args: unknown[]) => void): unknown;
  off?(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(
    event: string,
    listener: (...args: unknown[]) => void
  ): unknown;
};
export type NodeNextFunction = (error?: unknown) => void;
export type NodeHandlerOptions = { origin?: string };
export type NodeMiddleware = (
  req: NodeIncomingRequest,
  res: NodeServerResponse,
  next?: NodeNextFunction
) => Promise<boolean>;

const isEncryptedSocket = (socket: object | null | undefined): boolean =>
  typeof socket === 'object' &&
  socket !== null &&
  'encrypted' in socket &&
  Boolean((socket as { encrypted?: unknown }).encrypted);

function toWebRequest(req: NodeIncomingRequest, options: NodeHandlerOptions) {
  const rawUrl = req.originalUrl ?? req.url ?? '/';
  const cut = rawUrl.search(/[?#]/);
  const rawPathname = cut === -1 ? rawUrl : rawUrl.slice(0, cut);
  const host =
    typeof req.headers.host === 'string' && req.headers.host.trim()
      ? req.headers.host
      : 'localhost';
  const origin =
    options.origin ??
    `${isEncryptedSocket(req.socket) ? 'https' : 'http'}://${host}`;
  const url = new URL(rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`, origin);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) for (const item of v) headers.append(k, item);
    else headers.set(k, v);
  }
  return {
    request: new Request(url, { method: req.method ?? 'GET', headers }),
    rawPathname,
  };
}

const unbindEvent = (
  res: NodeServerResponse,
  event: string,
  fn: (...args: unknown[]) => void
) => (res.off ? res.off(event, fn) : res.removeListener?.(event, fn));

function waitForDrain(res: NodeServerResponse, onClosed: () => void) {
  return new Promise<void>((resolve, reject) => {
    const off = () => {
      unbindEvent(res, 'drain', onDrain);
      unbindEvent(res, 'close', onAbort);
      unbindEvent(res, 'error', onErr);
    };
    const onDrain = () => {
      off();
      resolve();
    };
    const onAbort = () => {
      off();
      onClosed();
      resolve();
    };
    const onErr = (err: unknown) => {
      off();
      reject(err);
    };
    res.once!('drain', onDrain);
    res.once!('close', onAbort);
    res.once!('error', onErr);
  });
}

async function writeResponseBody(
  body: ReadableStream<Uint8Array>,
  res: NodeServerResponse
): Promise<void> {
  const reader = body.getReader();
  let closed = Boolean(res.destroyed || res.writableEnded);
  const onClose = () => {
    closed = true;
    reader.cancel().catch(() => undefined);
  };
  res.once?.('close', onClose);
  try {
    while (!closed) {
      const { done, value } = await reader.read();
      if (done || closed) break;
      if (value?.byteLength && res.write(value) === false && res.once) {
        await waitForDrain(res, () => {
          closed = true;
        });
      }
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    unbindEvent(res, 'close', onClose);
    reader.releaseLock();
  }
}

export function createNodeHandler(
  handler: GTEdgeHandler,
  options: NodeHandlerOptions = {}
): NodeMiddleware {
  return async (req, res, next) => {
    try {
      const { request, rawPathname } = toWebRequest(req, options);
      const response = await handler.handle(request, { rawPathname });
      if (response === null) {
        next?.();
        return false;
      }
      res.statusCode = response.status;
      const cookies = response.headers.getSetCookie?.() ?? [];
      if (cookies.length > 0) res.setHeader('set-cookie', cookies);
      response.headers.forEach((v, k) => {
        if (k !== 'set-cookie') res.setHeader(k, v);
      });
      if (response.body) await writeResponseBody(response.body, res);
      if (!res.destroyed && !res.writableEnded) res.end();
      return true;
    } catch (error) {
      if (next) {
        next(error);
        return false;
      }
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('content-type', 'text/plain; charset=utf-8');
        res.end('Internal Server Error');
      } else if (!res.destroyed && !res.writableEnded) {
        if (res.destroy) res.destroy();
        else res.end();
      }
      return true;
    }
  };
}
