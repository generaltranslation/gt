import type { IncomingMessage, ServerResponse } from 'node:http';
import { createNodeHandler, type NodeHandlerOptions } from './node.js';

export type ExpressLikeRequest = IncomingMessage & {
  originalUrl?: string;
};

export type ExpressLikeResponse = ServerResponse;

export type ExpressNextFunction = (error?: unknown) => void;

export type ExpressMiddlewareOptions = NodeHandlerOptions;

export function createExpressMiddleware(
  options: ExpressMiddlewareOptions
): (
  req: ExpressLikeRequest,
  res: ExpressLikeResponse,
  next: ExpressNextFunction
) => void {
  const handle = createNodeHandler(options);
  return (req, res, next) => {
    handle(req, res, req.originalUrl ?? req.url ?? '/').then(
      (handled) => {
        if (!handled) next();
      },
      (error: unknown) => {
        next(error);
      }
    );
  };
}
