<div align="center">

# health-check

[![npm](https://img.shields.io/npm/v/@the-node-forge/health-check.svg)](https://www.npmjs.com/package/@the-node-forge/health-check)
[![CI](https://github.com/The-Node-Forge/health-check/actions/workflows/ci.yaml/badge.svg)](https://github.com/The-Node-Forge/health-check/actions/workflows/ci.yaml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

[Documentation](https://the-node-forge.github.io/health-check/)

</div>

Health, liveness and readiness endpoints for Node services. Checks run in parallel
with timeouts, failures are split into critical (`down`, 503) and non-critical
(`degraded`, 200), and frequent probes don't hammer your database.

- **Zero dependencies**, ESM and CommonJS, full TypeScript types
- `/health`, `/health/live` and `/health/ready` for Express, Fastify, Koa, Node
  `http` and Web `Request` (Next.js, Hono, Bun, Deno)
- Per-check timeouts with an `AbortSignal`, concurrent probes share one run, optional
  caching
- Readiness turns `down` while shutting down; pairs with
  [graceful-shutdown](https://www.npmjs.com/package/@the-node-forge/graceful-shutdown)
- Error messages hidden in production, since they can contain connection strings

## Installation

```sh
npm install @the-node-forge/health-check
```

Requires Node.js 22 or later.

## Usage

```ts
import express from 'express';
import { createHealthCheck, httpCheck } from '@the-node-forge/health-check';
import { healthRoutes } from '@the-node-forge/health-check/node';

const health = createHealthCheck({
  version: process.env.npm_package_version,
  checks: {
    db: () => pool.query('select 1'),
    payments: httpCheck('https://payments.internal/health'),
    cache: { check: () => redis.ping(), critical: false },
  },
});

const app = express();
app.use(healthRoutes(health));
```

`GET /health` then returns:

```json
{
  "status": "degraded",
  "checks": {
    "db": { "status": "up", "critical": true, "durationMs": 3 },
    "payments": {
      "status": "up",
      "critical": true,
      "durationMs": 41,
      "details": { "statusCode": 200 }
    },
    "cache": {
      "status": "down",
      "critical": false,
      "durationMs": 2001,
      "error": "timed out after 2000ms"
    }
  },
  "uptime": 5321,
  "timestamp": "2026-12-13T20:00:00.000Z",
  "version": "1.4.0"
}
```

## Endpoints

| Path            | Runs checks | 200 when               | 503 when                                 |
| --------------- | ----------- | ---------------------- | ---------------------------------------- |
| `/health`       | yes         | `up` or `degraded`     | a critical check fails                   |
| `/health/live`  | no          | the process can answer | never                                    |
| `/health/ready` | yes         | `up` or `degraded`     | a critical check fails, or shutting down |

All responses are JSON with `Cache-Control: no-store`, and `HEAD` is supported.
Change the base path with `{ path: '/status' }`.

For Kubernetes, point the liveness probe at `/health/live` and the readiness probe at
`/health/ready`. Keeping dependency checks out of liveness stops a database outage
from restarting every pod.

## Checks

A check is a function. It passes unless it throws, rejects or returns `false`.
Anything else it returns (other than `true`) is reported as `details`.

```ts
checks: {
  db: () => pool.query('select 1'),
  queue: async () => ({ waiting: await queue.count() }),
  redis: () => redis.status === 'ready',
  search: { check: (signal) => fetch(searchUrl, { signal }), critical: false, timeout: 500 },
}
```

The `signal` is aborted when the check times out, so you can cancel the work.

### Recipes

```ts
// postgres (pg)
db: () => pool.query('select 1'),
// mysql2
db: () => pool.query('select 1'),
// prisma
db: () => prisma.$queryRaw`select 1`,
// mongoose
mongo: () => mongoose.connection.db.admin().ping(),
// ioredis / node-redis
redis: () => redis.ping(),
```

### Built-in checks

```ts
import { httpCheck, tcpCheck } from '@the-node-forge/health-check';

checks: {
  api: httpCheck('https://api.internal/health', { expectStatus: [200, 204] }),
  smtp: tcpCheck('smtp.internal', 587),
}
```

`httpCheck` passes on any 2xx unless `expectStatus` is set, and accepts `method`,
`headers` and a custom `fetch`. `tcpCheck` passes when the port accepts a connection.

## Options

| Option         | Default                     | Description                                                  |
| -------------- | --------------------------- | ------------------------------------------------------------ |
| `checks`       | `{}`                        | Named checks: a function, or `{ check, critical, timeout }`. |
| `timeout`      | `3000`                      | Default per-check timeout in ms.                             |
| `cacheTtl`     | `0`                         | Reuse a report for this many ms.                             |
| `exposeErrors` | `NODE_ENV !== 'production'` | Include error messages. Timeouts are always shown.           |
| `version`      |                             | Added to every report.                                       |

Concurrent requests always share a single run, even with `cacheTtl: 0`.

## Frameworks

```ts
// node http or express
import { healthRoutes, healthHandler } from '@the-node-forge/health-check/node';
app.use(healthRoutes(health));
app.get('/healthz', healthHandler(health, 'ready'));

// fastify
import { fastifyHealth } from '@the-node-forge/health-check/fastify';
app.register(fastifyHealth(health));

// koa
import { koaHealth } from '@the-node-forge/health-check/koa';
app.use(koaHealth(health));

// next.js route handler: app/api/health/route.ts
import { healthResponse } from '@the-node-forge/health-check/web';
export const GET = () => healthResponse(health, 'ready');

// hono, bun, deno
import { handleHealthRequest } from '@the-node-forge/health-check/web';
const res = await handleHealthRequest(health, request);
if (res) return res;
```

## Graceful shutdown

Call `health.markShuttingDown()` when shutdown starts so the load balancer stops
sending traffic before connections are drained. With
[graceful-shutdown](https://www.npmjs.com/package/@the-node-forge/graceful-shutdown):

```ts
createShutdown({
  servers: [server],
  beforeShutdown: () => health.markShuttingDown(),
  delay: 5000,
});
```

## API

- `createHealthCheck(options)` returns
  `{ run, live, ready, probe, markShuttingDown, shuttingDown, addCheck, removeCheck }`
- `run()` runs every check and returns the full report
- `live()` returns `{ status: 'up', uptime, timestamp }` without running checks
- `ready()` is `run()`, or `down` with `shuttingDown: true` after
  `markShuttingDown()`
- `probe(kind)` returns `{ statusCode, body }` for `'health' | 'live' | 'ready'`

## License

MIT
