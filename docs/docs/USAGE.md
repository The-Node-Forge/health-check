---
title: Usage
description: Examples.
sidebar_position: 3
---

### Define checks

```ts
import { createHealthCheck, httpCheck } from '@the-node-forge/health-check';

const health = createHealthCheck({
  checks: {
    db: () => pool.query('select 1'),
    payments: httpCheck('https://payments.internal/health'),
    cache: { check: () => redis.ping(), critical: false },
  },
});
```

### Express / Node http

```ts
import { healthRoutes } from '@the-node-forge/health-check/node';

app.use(healthRoutes(health));
```

### Fastify

```ts
import { fastifyHealth } from '@the-node-forge/health-check/fastify';

app.register(fastifyHealth(health));
```

### Koa

```ts
import { koaHealth } from '@the-node-forge/health-check/koa';

app.use(koaHealth(health));
```

### Next.js

```ts
import { healthResponse } from '@the-node-forge/health-check/web';

export const GET = () => healthResponse(health, 'ready');
```

### Kubernetes

```yaml
livenessProbe:
  httpGet: { path: /health/live, port: 3000 }
readinessProbe:
  httpGet: { path: /health/ready, port: 3000 }
```
