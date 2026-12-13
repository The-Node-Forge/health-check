import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import Fastify from 'fastify';
import Koa from 'koa';

import { createHealthCheck, type HealthCheck } from '../src/index.js';
import { fastifyHealth } from '../src/middleware/fastify.js';
import { koaHealth } from '../src/middleware/koa.js';
import { healthHandler, healthRoutes } from '../src/middleware/node.js';
import { handleHealthRequest, healthResponse } from '../src/middleware/web.js';

const serve = async (handler: Parameters<typeof createServer>[1]) => {
  const server: Server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, close: () => server.close() };
};

const healthy = () =>
  createHealthCheck({ version: '1.0.0', checks: { db: () => true } });
const broken = () => createHealthCheck({ checks: { db: () => false } });

const expectProbeEndpoints = async (
  base: string,
  health: HealthCheck,
  prefix = '/health',
) => {
  const full = await fetch(`${base}${prefix}`);
  expect(full.status).toBe(200);
  expect(full.headers.get('content-type')).toMatch(/application\/json/);
  expect(full.headers.get('cache-control')).toBe('no-store');
  expect(await full.json()).toMatchObject({
    status: 'up',
    version: '1.0.0',
    checks: { db: { status: 'up' } },
  });

  const live = await fetch(`${base}${prefix}/live`);
  expect(await live.json()).toMatchObject({ status: 'up' });

  expect((await fetch(`${base}${prefix}/ready`)).status).toBe(200);
  health.markShuttingDown();
  const ready = await fetch(`${base}${prefix}/ready`);
  expect(ready.status).toBe(503);
  expect(await ready.json()).toMatchObject({ status: 'down', shuttingDown: true });
  expect((await fetch(`${base}${prefix}/live`)).status).toBe(200);
};

describe('node http', () => {
  it('serves all three probes', async () => {
    const health = healthy();
    const { base, close } = await serve(healthRoutes(health));
    await expectProbeEndpoints(base, health);
    close();
  });

  it('returns 503 when a critical check fails', async () => {
    const { base, close } = await serve(healthRoutes(broken()));
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: 'down' });
    close();
  });

  it('answers HEAD without a body', async () => {
    const { base, close } = await serve(healthRoutes(healthy()));
    const res = await fetch(`${base}/health`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
    close();
  });

  it('404s other paths and methods when there is no next', async () => {
    const { base, close } = await serve(healthRoutes(healthy()));
    expect((await fetch(`${base}/other`)).status).toBe(404);
    expect((await fetch(`${base}/health`, { method: 'POST' })).status).toBe(404);
    close();
  });

  it('uses a custom path', async () => {
    const health = healthy();
    const { base, close } = await serve(healthRoutes(health, { path: '/status' }));
    await expectProbeEndpoints(base, health, '/status');
    expect((await fetch(`${base}/health`)).status).toBe(404);
    close();
  });

  it('serves a single probe with healthHandler', async () => {
    const health = broken();
    const { base, close } = await serve(healthHandler(health, 'live'));
    expect((await fetch(`${base}/anything`)).status).toBe(200);
    close();
    const all = await serve(healthHandler(health));
    expect((await fetch(`${all.base}/x`)).status).toBe(503);
    all.close();
  });
});

describe('express', () => {
  it('serves probes and passes other requests on', async () => {
    const health = healthy();
    const app = express();
    app.use(healthRoutes(health));
    app.get('/hello', (_req, res) => res.send('hi'));
    app.get('/healthz', healthHandler(health, 'ready'));
    const { base, close } = await serve(app);
    expect(await (await fetch(`${base}/hello`)).text()).toBe('hi');
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
    await expectProbeEndpoints(base, health);
    expect((await fetch(`${base}/healthz`)).status).toBe(503);
    close();
  });

  it('works when mounted under a prefix', async () => {
    const health = healthy();
    const app = express();
    app.use('/ops', healthRoutes(health));
    const { base, close } = await serve(app);
    await expectProbeEndpoints(base, health, '/ops/health');
    close();
  });
});

describe('fastify', () => {
  const start = async (health: HealthCheck, options = {}) => {
    const app = Fastify();
    app.register(fastifyHealth(health, options));
    app.get('/hello', async () => 'hi');
    const base = await app.listen({ port: 0, host: '127.0.0.1' });
    return { base, close: () => app.close() };
  };

  it('serves all three probes', async () => {
    const health = healthy();
    const { base, close } = await start(health);
    await expectProbeEndpoints(base, health);
    expect(await (await fetch(`${base}/hello`)).text()).toBe('hi');
    await close();
  });

  it('answers HEAD and uses a custom path', async () => {
    const { base, close } = await start(broken(), { path: '/status/' });
    const head = await fetch(`${base}/status`, { method: 'HEAD' });
    expect(head.status).toBe(503);
    expect((await fetch(`${base}/status/live`)).status).toBe(200);
    await close();
  });
});

describe('koa', () => {
  it('serves all three probes and passes other requests on', async () => {
    const health = healthy();
    const app = new Koa();
    app.use(koaHealth(health));
    app.use((ctx) => {
      ctx.body = 'fallthrough';
    });
    const { base, close } = await serve(app.callback());
    expect(await (await fetch(`${base}/other`)).text()).toBe('fallthrough');
    expect(await (await fetch(`${base}/health`, { method: 'POST' })).text()).toBe(
      'fallthrough',
    );
    await expectProbeEndpoints(base, health);
    close();
  });

  it('uses a custom path', async () => {
    const app = new Koa();
    app.use(koaHealth(broken(), { path: '/status' }));
    const { base, close } = await serve(app.callback());
    expect((await fetch(`${base}/status/ready`)).status).toBe(503);
    close();
  });
});

describe('web Request', () => {
  const request = (path: string, method = 'GET') =>
    new Request(`https://app.example${path}`, { method });

  it('answers probe paths and ignores others', async () => {
    const health = healthy();
    const res = await handleHealthRequest(health, request('/health'));
    expect(res?.status).toBe(200);
    expect(res?.headers.get('cache-control')).toBe('no-store');
    expect(await res?.json()).toMatchObject({ status: 'up' });
    expect(await handleHealthRequest(health, request('/api/users'))).toBeUndefined();
    expect(
      await handleHealthRequest(health, request('/health', 'POST')),
    ).toBeUndefined();
    health.markShuttingDown();
    expect(
      (await handleHealthRequest(health, request('/health/ready')))?.status,
    ).toBe(503);
  });

  it('answers HEAD without a body and supports a custom path', async () => {
    const res = await handleHealthRequest(broken(), request('/ops/live', 'HEAD'), {
      path: '/ops',
    });
    expect(res?.status).toBe(200);
    expect(await res?.text()).toBe('');
  });

  it('builds a response for one probe', async () => {
    const res = await healthResponse(broken(), 'ready');
    expect(res.status).toBe(503);
    expect((await healthResponse(broken())).status).toBe(503);
  });
});
