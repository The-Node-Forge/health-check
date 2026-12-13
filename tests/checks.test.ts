import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createHealthCheck, httpCheck, tcpCheck } from '../src/index.js';

let server: Server;
let base = '';
let port = 0;
const seen: { method?: string; header?: string }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({
      method: req.method,
      header: req.headers['x-probe'] as string | undefined,
    });
    const status = Number(
      new URL(req.url ?? '/', 'http://x').searchParams.get('status') ?? 200,
    );
    if (req.url?.startsWith('/slow')) {
      setTimeout(() => res.end('late'), 500).unref();
      return;
    }
    res.statusCode = status;
    res.end('body');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  ({ port } = server.address() as AddressInfo);
  base = `http://127.0.0.1:${port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const runOne = async (check: ReturnType<typeof httpCheck>, timeout = 1000) =>
  (await createHealthCheck({ timeout, checks: { c: check } }).run()).checks.c;

describe('httpCheck', () => {
  it('passes on 2xx and reports the status', async () => {
    expect(await runOne(httpCheck(`${base}/ok`))).toMatchObject({
      status: 'up',
      details: { statusCode: 200 },
    });
    expect((await runOne(httpCheck(`${base}/?status=204`)))?.status).toBe('up');
  });

  it.each([301, 404, 500, 503])('fails on %i by default', async (status) => {
    expect(await runOne(httpCheck(`${base}/?status=${status}`))).toMatchObject({
      status: 'down',
      error: `unexpected status ${status}`,
    });
  });

  it('accepts expected statuses', async () => {
    expect(
      (await runOne(httpCheck(`${base}/?status=401`, { expectStatus: [200, 401] })))
        ?.status,
    ).toBe('up');
    expect(
      (await runOne(httpCheck(`${base}/?status=200`, { expectStatus: 204 })))
        ?.status,
    ).toBe('down');
  });

  it('sends the method and headers', async () => {
    seen.length = 0;
    await runOne(
      httpCheck(new URL(`${base}/`), {
        method: 'HEAD',
        headers: { 'x-probe': 'yes' },
      }),
    );
    expect(seen).toEqual([{ method: 'HEAD', header: 'yes' }]);
  });

  it('is cut off by the check timeout', async () => {
    expect(await runOne(httpCheck(`${base}/slow`), 40)).toMatchObject({
      status: 'down',
      error: 'timed out after 40ms',
    });
  });

  it('fails when the server is unreachable', async () => {
    const dead = createServer();
    await new Promise<void>((r) => dead.listen(0, '127.0.0.1', r));
    const deadPort = (dead.address() as AddressInfo).port;
    await new Promise((r) => dead.close(r));
    expect((await runOne(httpCheck(`http://127.0.0.1:${deadPort}/`)))?.status).toBe(
      'down',
    );
  });

  it('uses a custom fetch', async () => {
    const fetch = jest.fn(async () => new Response(null, { status: 200 }));
    expect((await runOne(httpCheck('https://x.test', { fetch })))?.status).toBe(
      'up',
    );
    expect(fetch).toHaveBeenCalledWith(
      'https://x.test',
      expect.objectContaining({ method: 'GET' }),
    );
  });
});

describe('tcpCheck', () => {
  it('passes when the port accepts connections', async () => {
    expect((await runOne(tcpCheck('127.0.0.1', port)))?.status).toBe('up');
  });

  it('fails when nothing is listening', async () => {
    const dead = createServer();
    await new Promise<void>((r) => dead.listen(0, '127.0.0.1', r));
    const deadPort = (dead.address() as AddressInfo).port;
    await new Promise((r) => dead.close(r));
    const result = await runOne(tcpCheck('127.0.0.1', deadPort));
    expect(result?.status).toBe('down');
    expect(result?.error).toMatch(/ECONNREFUSED/);
  });

  it('stops right away with an aborted signal', async () => {
    const reason = new Error('stop');
    await expect(
      tcpCheck('127.0.0.1', port)(AbortSignal.abort(reason)),
    ).rejects.toBe(reason);
  });

  it('stops when aborted while connecting', async () => {
    const controller = new AbortController();
    const pending = tcpCheck('10.255.255.1', 9)(controller.signal);
    controller.abort(new Error('timeout'));
    await expect(pending).rejects.toThrow('timeout');
  });
});
