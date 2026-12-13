import type { IncomingMessage, ServerResponse } from 'node:http';

import type { HealthCheck } from '../health.js';
import type { ProbeKind } from '../types.js';
import { HEADERS, isReadMethod, matchProbe, type RouteOptions } from './routes.js';

const send = async (
  health: HealthCheck,
  kind: ProbeKind,
  req: IncomingMessage,
  res: ServerResponse,
) => {
  const { statusCode, body } = await health.probe(kind);
  res.writeHead(statusCode, HEADERS);
  res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body));
};

/**
 * A request handler for one probe, for `http.createServer` or an Express route.
 *
 * @example
 * app.get('/healthz', healthHandler(health, 'ready'));
 */
export const healthHandler =
  (health: HealthCheck, kind: ProbeKind = 'health') =>
  (req: IncomingMessage, res: ServerResponse) =>
    send(health, kind, req, res);

/**
 * Middleware serving `/health`, `/health/live` and `/health/ready`. Other requests go to
 * `next`, or get a 404 when there is no `next`.
 *
 * @example
 * app.use(healthRoutes(health));
 */
export const healthRoutes =
  (health: HealthCheck, options: RouteOptions = {}) =>
  async (
    req: IncomingMessage,
    res: ServerResponse,
    next?: (err?: unknown) => void,
  ) => {
    const kind = isReadMethod(req.method)
      ? matchProbe(req.url ?? '/', options.path)
      : undefined;
    if (kind) return send(health, kind, req, res);
    if (next) return next();
    res.writeHead(404, HEADERS);
    res.end(JSON.stringify({ error: 'not found' }));
  };

export type { RouteOptions } from './routes.js';
