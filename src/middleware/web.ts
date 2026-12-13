import type { HealthCheck } from '../health.js';
import type { ProbeKind } from '../types.js';
import { HEADERS, isReadMethod, matchProbe, type RouteOptions } from './routes.js';

/**
 * Returns a `Response` for one probe, for Next.js route handlers, Hono, Bun or Deno.
 *
 * @example
 * export const GET = () => healthResponse(health, 'ready');
 */
export const healthResponse = async (
  health: HealthCheck,
  kind: ProbeKind = 'health',
  method = 'GET',
): Promise<Response> => {
  const { statusCode, body } = await health.probe(kind);
  return new Response(method === 'HEAD' ? null : JSON.stringify(body), {
    status: statusCode,
    headers: HEADERS,
  });
};

/**
 * Answers `/health`, `/health/live` and `/health/ready`, or returns `undefined` for other requests.
 *
 * @example
 * const res = await handleHealthRequest(health, request);
 * if (res) return res;
 */
export const handleHealthRequest = async (
  health: HealthCheck,
  request: Request,
  options: RouteOptions = {},
): Promise<Response | undefined> => {
  if (!isReadMethod(request.method)) return undefined;
  const kind = matchProbe(new URL(request.url).pathname, options.path);
  return kind ? healthResponse(health, kind, request.method) : undefined;
};

export type { RouteOptions } from './routes.js';
