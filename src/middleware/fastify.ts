import type { HealthCheck } from '../health.js';
import type { ProbeKind } from '../types.js';
import { HEADERS, trimSlashes, type RouteOptions } from './routes.js';

export interface FastifyReply {
  code(statusCode: number): FastifyReply;
  headers(values: Record<string, string>): FastifyReply;
  send(payload?: unknown): FastifyReply;
}

export interface FastifyInstance {
  get(
    path: string,
    handler: (req: unknown, reply: FastifyReply) => Promise<unknown>,
  ): unknown;
}

/**
 * Fastify plugin that adds `GET /health`, `/health/live` and `/health/ready` (HEAD included).
 *
 * @example
 * app.register(fastifyHealth(health));
 */
export const fastifyHealth = (health: HealthCheck, options: RouteOptions = {}) => {
  const base = trimSlashes(options.path ?? '/health');
  return async (fastify: FastifyInstance) => {
    const route = (path: string, kind: ProbeKind) =>
      fastify.get(path, async (_req, reply) => {
        const { statusCode, body } = await health.probe(kind);
        return reply.code(statusCode).headers(HEADERS).send(body);
      });
    route(base || '/', 'health');
    route(`${base}/live`, 'live');
    route(`${base}/ready`, 'ready');
  };
};

export type { RouteOptions } from './routes.js';
