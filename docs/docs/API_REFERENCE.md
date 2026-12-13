---
title: API Reference
description: Functions, options and reports.
sidebar_position: 4
---

### `createHealthCheck(options)`

| Option         | Default                     | Description                                    |
| -------------- | --------------------------- | ---------------------------------------------- |
| `checks`       | `{}`                        | A function, or `{ check, critical, timeout }`. |
| `timeout`      | `3000`                      | Default per-check timeout in ms.               |
| `cacheTtl`     | `0`                         | Reuse a report for this many ms.               |
| `exposeErrors` | `NODE_ENV !== 'production'` | Include error messages.                        |
| `version`      |                             | Added to reports.                              |

Returns `run()`, `live()`, `ready()`, `probe(kind)`, `markShuttingDown()`,
`shuttingDown`, `addCheck(name, check)` and `removeCheck(name)`.

### Statuses

- `up`: every check passed (200)
- `degraded`: only non-critical checks failed (200)
- `down`: a critical check failed, or readiness while shutting down (503)

### Built-in checks

- `httpCheck(url, { expectStatus, method, headers, fetch })`
- `tcpCheck(host, port)`

### Handlers

| Import                                 | Export                                  |
| -------------------------------------- | --------------------------------------- |
| `@the-node-forge/health-check/node`    | `healthRoutes`, `healthHandler`         |
| `@the-node-forge/health-check/fastify` | `fastifyHealth`                         |
| `@the-node-forge/health-check/koa`     | `koaHealth`                             |
| `@the-node-forge/health-check/web`     | `healthResponse`, `handleHealthRequest` |
