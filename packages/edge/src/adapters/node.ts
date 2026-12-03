import type { GTEdgeHandler } from '../core/types.js';

export type NodeIncomingRequest = {
  method?: string;
  url?: string;
  originalUrl?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: { encrypted?: boolean };
};
export type NodeServerResponse = {
  statusCode: number;
  headersSent?: boolean;
  setHeader(name: string, value: string | string[]): unknown;
  write(chunk: Uint8Array): unknown;
  end(chunk?: Uint8Array | string): unknown;
};
export type NodeNextFunction = (error?: unknown) => void;
export type NodeHandlerOptions = { origin?: string };
export type NodeMiddleware = (
  req: NodeIncomingRequest,
  res: NodeServerResponse,
  next?: NodeNextFunction
) => Promise<boolean>;

function toWebRequest(req: NodeIncomingRequest, options: NodeHandlerOptions) {
  const rawUrl = req.originalUrl ?? req.url ?? '/';
  const cut = rawUrl.search(/[?#]/);
  const rawPathname = cut === -1 ? rawUrl : rawUrl.slice(0, cut);
  const host =
    typeof req.headers.host === 'string' && req.headers.host.trim()
      ? req.headers.host
      : 'localhost';
  const origin =
    options.origin ?? `${req.socket?.encrypted ? 'https' : 'http'}://${host}`;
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
      if (response.body) {
        const reader = response.body.getReader();
        try {
          for (let r = await reader.read(); !r.done; r = await reader.read()) {
            if (r.value) res.write(r.value);
          }
        } finally {
          reader.releaseLock();
        }
      }
      res.end();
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
      }
      return true;
    }
  };
}
