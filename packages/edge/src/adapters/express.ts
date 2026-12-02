import type { IncomingMessage, ServerResponse } from 'node:http';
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
      basePath: req.baseUrl ?? '',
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
