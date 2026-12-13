import { createServer } from 'node:http';

import {
  createHealthCheck,
  httpCheck,
  tcpCheck,
  type HealthReport,
} from '@the-node-forge/health-check';
import { fastifyHealth } from '@the-node-forge/health-check/fastify';
import { koaHealth } from '@the-node-forge/health-check/koa';
import { healthHandler, healthRoutes } from '@the-node-forge/health-check/node';
import {
  handleHealthRequest,
  healthResponse,
} from '@the-node-forge/health-check/web';

const health = createHealthCheck({
  timeout: 2000,
  cacheTtl: 1000,
  checks: {
    db: async () => ({ connections: 3 }),
    api: httpCheck('https://example.com/health'),
    redis: { check: tcpCheck('localhost', 6379), critical: false },
  },
});

createServer(healthRoutes(health)).listen(0);
export const handlers = [
  healthHandler(health, 'ready'),
  fastifyHealth(health),
  koaHealth(health),
];
export const web = async (req: Request) =>
  (await handleHealthRequest(health, req)) ?? healthResponse(health, 'live');
export const report: Promise<HealthReport> = health.run();
health.markShuttingDown();
