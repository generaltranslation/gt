import type { IncomingMessage, ServerResponse } from 'node:http';
import { stripTrailingSlashes } from '../core/slashes.js';
import { createInternalNodeHandler, type NodeHandlerOptions } from './node.js';

export type ExpressLikeRequest = IncomingMessage & {
  originalUrl?: string;
  baseUrl?: string;
};

export type ExpressLikeResponse = ServerResponse;

export type ExpressNextFunction = (error?: unknown) => void;

export type ExpressMiddlewareOptions = NodeHandlerOptions;

/** The mount-relative request target, spelled as the client sent it when Express kept that spelling. */
function mountRelativeTarget(req: ExpressLikeRequest): string {
  const url = req.url ?? '/';
  const { originalUrl, baseUrl = '' } = req;
  if (originalUrl === undefined) return url;
  if (baseUrl === '') return originalUrl;
  if (!originalUrl.startsWith(baseUrl)) return url;
  const rest = originalUrl.slice(baseUrl.length);
  if (rest === '' || rest.startsWith('?')) return `/${rest}`;
  return rest.startsWith('/') ? rest : url;
}

/** Prefixes root-relative redirect targets with the mount path, as the handler only sees mount-relative URLs. */
function mountRedirect(
  baseUrl: string
): ((response: Response) => Response) | undefined {
  const base = stripTrailingSlashes(baseUrl);
  if (base === '') return undefined;
  return (response) => {
    const location = response.headers.get('location');
    if (
      response.status < 300 ||
      response.status > 399 ||
      location === null ||
      !location.startsWith('/') ||
      location.startsWith('//') ||
      location.startsWith(`${base}/`)
    ) {
      return response;
    }
    const headers = new Headers(response.headers);
    headers.set('location', `${base}${location}`);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

export function createExpressMiddleware(
  options: ExpressMiddlewareOptions
): (
  req: ExpressLikeRequest,
  res: ExpressLikeResponse,
  next: ExpressNextFunction
) => void {
  const handle = createInternalNodeHandler(options);
  return (req, res, next) => {
    handle(req, res, {
      rawTarget: mountRelativeTarget(req),
      rewriteResponse: mountRedirect(req.baseUrl ?? ''),
    }).then(
      (handled) => {
        if (!handled) next();
      },
      (error: unknown) => {
        next(error);
      }
    );
  };
}
