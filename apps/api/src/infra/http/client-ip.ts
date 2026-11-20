import { isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';

/**
 * B14 · Client IP behind Railway. The public edge OVERWRITES `X-Real-IP` with the connecting
 * client's address on every request (callers cannot set it), and the `web` service forwards it
 * unchanged when it rewrites /api/* to the private API. The hop count in `X-Forwarded-For` is
 * not a stable contract, so with CLIENT_IP_HEADER=x-real-ip the API derives the client IP from
 * that single header: the middleware turns it into a one-entry `X-Forwarded-For` and Express
 * trusts exactly one hop. Anything that is not a plain IP is dropped (then `req.ip` is the
 * peer, e.g. the cron service on the private network).
 * Only valid while the API has no public domain: every request comes through the edge + web
 * or from a private service.
 */
export function clientIpFromHeader(header: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const raw = req.headers[header];
    const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    if (value && isIP(value)) req.headers['x-forwarded-for'] = value;
    else delete req.headers['x-forwarded-for'];
    next();
  };
}
