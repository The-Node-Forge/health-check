import type { HealthCheck } from '../health.js';
import { HEADERS, isReadMethod, matchProbe, type RouteOptions } from './routes.js';

export interface KoaContext {
  method: string;
  path: string;
  status: number;
  body: unknown;
  set(headers: Record<string, string>): void;
}

/**
 * Koa middleware serving `/health`, `/health/live` and `/health/ready`.
 *
 * @example
 * app.use(koaHealth(health));
 */
export const koaHealth =
  (health: HealthCheck, options: RouteOptions = {}) =>
  async (ctx: KoaContext, next: () => Promise<unknown>) => {
    const kind = isReadMethod(ctx.method)
      ? matchProbe(ctx.path, options.path)
      : undefined;
    if (!kind) return next();
    const { statusCode, body } = await health.probe(kind);
    ctx.status = statusCode;
    ctx.set(HEADERS);
    ctx.body = body;
  };

export type { RouteOptions } from './routes.js';
