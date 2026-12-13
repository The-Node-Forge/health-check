import { CheckTimeoutError, createHealthCheck, statusCode } from '../src/index.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (message: string) => () => {
  throw new Error(message);
};

describe('status', () => {
  it('is up when every check passes', async () => {
    const health = createHealthCheck({
      checks: { db: () => undefined, cache: async () => true },
    });
    const report = await health.run();
    expect(report.status).toBe('up');
    expect(report.checks.db).toMatchObject({ status: 'up', critical: true });
    expect(report.checks.db?.durationMs).toEqual(expect.any(Number));
    expect(statusCode(report)).toBe(200);
  });

  it('is up with no checks', async () => {
    expect((await createHealthCheck().run()).status).toBe('up');
  });

  it('is down when a critical check fails', async () => {
    const report = await createHealthCheck({
      checks: { db: fail('no db'), cache: () => true },
    }).run();
    expect(report.status).toBe('down');
    expect(report.checks.db).toMatchObject({ status: 'down', error: 'no db' });
    expect(statusCode(report)).toBe(503);
  });

  it('is degraded when only non-critical checks fail', async () => {
    const report = await createHealthCheck({
      checks: {
        db: () => true,
        cache: { check: fail('no cache'), critical: false },
      },
    }).run();
    expect(report.status).toBe('degraded');
    expect(report.checks.cache).toMatchObject({ status: 'down', critical: false });
    expect(statusCode(report)).toBe(200);
  });

  it('is down when critical and non-critical checks both fail', async () => {
    const report = await createHealthCheck({
      checks: { db: fail('x'), cache: { check: fail('y'), critical: false } },
    }).run();
    expect(report.status).toBe('down');
  });
});

describe('check results', () => {
  it('treats false as down', async () => {
    const report = await createHealthCheck({ checks: { ready: () => false } }).run();
    expect(report.checks.ready).toMatchObject({
      status: 'down',
      error: 'check returned false',
    });
  });

  it('keeps returned values as details', async () => {
    const report = await createHealthCheck({
      checks: {
        db: async () => ({ connections: 4 }),
        zero: () => 0,
        text: () => 'ok',
      },
    }).run();
    expect(report.checks.db?.details).toEqual({ connections: 4 });
    expect(report.checks.zero?.details).toBe(0);
    expect(report.checks.text?.details).toBe('ok');
  });

  it('omits details for undefined and true', async () => {
    const report = await createHealthCheck({
      checks: { a: () => undefined, b: () => true },
    }).run();
    expect(report.checks.a).not.toHaveProperty('details');
    expect(report.checks.b).not.toHaveProperty('details');
  });

  it('handles sync throws, rejections and non-Error values', async () => {
    const report = await createHealthCheck({
      checks: {
        sync: fail('sync'),
        rejects: () => Promise.reject(new Error('async')),
        weird: () => {
          throw 'plain string';
        },
      },
    }).run();
    expect(report.checks.sync?.error).toBe('sync');
    expect(report.checks.rejects?.error).toBe('async');
    expect(report.checks.weird?.error).toBe('plain string');
  });

  it('runs checks in parallel', async () => {
    const start = performance.now();
    await createHealthCheck({
      checks: { a: () => sleep(80), b: () => sleep(80), c: () => sleep(80) },
    }).run();
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('timeouts', () => {
  it('fails a slow check and aborts its signal', async () => {
    let signal: AbortSignal | undefined;
    const report = await createHealthCheck({
      timeout: 30,
      checks: {
        slow: (s) => {
          signal = s;
          return sleep(500);
        },
      },
    }).run();
    expect(report.checks.slow).toMatchObject({
      status: 'down',
      error: 'timed out after 30ms',
    });
    expect(signal?.aborted).toBe(true);
    expect(signal?.reason).toBeInstanceOf(CheckTimeoutError);
  });

  it('uses a per-check timeout over the default', async () => {
    const report = await createHealthCheck({
      timeout: 1000,
      checks: { slow: { check: () => sleep(500), timeout: 20 } },
    }).run();
    expect(report.checks.slow?.error).toBe('timed out after 20ms');
  });

  it('does not leave an unhandled rejection when a timed-out check fails later', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    await createHealthCheck({
      timeout: 10,
      checks: {
        late: () => sleep(40).then(() => Promise.reject(new Error('late'))),
      },
    }).run();
    await sleep(80);
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe('error exposure', () => {
  const env = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = env;
  });

  it('hides error messages in production', async () => {
    process.env.NODE_ENV = 'production';
    const report = await createHealthCheck({
      checks: { db: fail('connect to postgres://admin:secret@db failed') },
    }).run();
    expect(report.checks.db?.error).toBe('check failed');
  });

  it('still shows timeouts in production', async () => {
    process.env.NODE_ENV = 'production';
    const report = await createHealthCheck({
      timeout: 10,
      checks: { s: () => sleep(200) },
    }).run();
    expect(report.checks.s?.error).toBe('timed out after 10ms');
  });

  it('can be forced either way', async () => {
    process.env.NODE_ENV = 'production';
    const shown = await createHealthCheck({
      exposeErrors: true,
      checks: { a: fail('boom') },
    }).run();
    expect(shown.checks.a?.error).toBe('boom');
    process.env.NODE_ENV = 'development';
    const hidden = await createHealthCheck({
      exposeErrors: false,
      checks: { a: fail('boom') },
    }).run();
    expect(hidden.checks.a?.error).toBe('check failed');
  });
});

describe('caching', () => {
  it('shares one run between concurrent calls', async () => {
    const check = jest.fn(() => sleep(30));
    const health = createHealthCheck({ checks: { db: check } });
    const [a, b, c] = await Promise.all([
      health.run(),
      health.run(),
      health.ready(),
    ]);
    expect(check).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('runs again for sequential calls without a cache', async () => {
    const check = jest.fn();
    const health = createHealthCheck({ checks: { db: check } });
    await health.run();
    await health.run();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('reuses a report within cacheTtl and refreshes after', async () => {
    const check = jest.fn();
    const health = createHealthCheck({ cacheTtl: 60, checks: { db: check } });
    await health.run();
    await health.run();
    expect(check).toHaveBeenCalledTimes(1);
    await sleep(80);
    await health.run();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('reflects recovery on the next run', async () => {
    let up = false;
    const health = createHealthCheck({ checks: { db: () => up } });
    expect((await health.run()).status).toBe('down');
    up = true;
    expect((await health.run()).status).toBe('up');
  });

  it('drops the cache when checks change', async () => {
    const health = createHealthCheck({
      cacheTtl: 10_000,
      checks: { db: () => true },
    });
    expect(Object.keys((await health.run()).checks)).toEqual(['db']);
    health.addCheck('cache', { check: () => false, critical: false });
    expect((await health.run()).status).toBe('degraded');
    health.removeCheck('cache');
    expect((await health.run()).status).toBe('up');
  });
});

describe('probes', () => {
  it('live never runs checks', () => {
    const check = jest.fn();
    const health = createHealthCheck({ version: '1.2.3', checks: { db: check } });
    const report = health.live();
    expect(report).toMatchObject({ status: 'up', version: '1.2.3' });
    expect(report.uptime).toEqual(expect.any(Number));
    expect(Date.parse(report.timestamp)).not.toBeNaN();
    expect(check).not.toHaveBeenCalled();
  });

  it('omits version when not set', async () => {
    expect(createHealthCheck().live()).not.toHaveProperty('version');
    expect(await createHealthCheck().run()).not.toHaveProperty('version');
  });

  it('ready runs checks until shutdown, then reports down without them', async () => {
    const check = jest.fn();
    const health = createHealthCheck({ checks: { db: check } });
    expect((await health.ready()).status).toBe('up');
    expect(health.shuttingDown).toBe(false);
    health.markShuttingDown();
    expect(health.shuttingDown).toBe(true);
    const report = await health.ready();
    expect(report).toMatchObject({ status: 'down', shuttingDown: true, checks: {} });
    expect(check).toHaveBeenCalledTimes(1);
    expect((await health.run()).status).toBe('up');
  });

  it('maps probes to status codes', async () => {
    const health = createHealthCheck({ checks: { db: () => false } });
    expect((await health.probe('live')).statusCode).toBe(200);
    expect((await health.probe('health')).statusCode).toBe(503);
    expect((await health.probe('ready')).statusCode).toBe(503);
  });
});
