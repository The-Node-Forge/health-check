import type {
  Check,
  CheckConfig,
  CheckResult,
  HealthCheckOptions,
  HealthReport,
  LiveReport,
  ProbeKind,
  ServiceStatus,
} from './types.js';

const DEFAULT_TIMEOUT = 3000;

export class CheckTimeoutError extends Error {
  constructor(readonly timeout: number) {
    super(`timed out after ${timeout}ms`);
    this.name = 'CheckTimeoutError';
  }
}

export interface HealthCheck {
  /** Runs every check and returns the full report. */
  run(): Promise<HealthReport>;
  /** Liveness: the process is running. Never runs checks. */
  live(): LiveReport;
  /** Readiness: like `run`, but `down` without running checks while shutting down. */
  ready(): Promise<HealthReport>;
  /** Runs the probe for `kind` and returns the HTTP status and body. */
  probe(
    kind: ProbeKind,
  ): Promise<{ statusCode: number; body: HealthReport | LiveReport }>;
  /** Makes readiness report `down`, e.g. from a graceful-shutdown hook. */
  markShuttingDown(): void;
  readonly shuttingDown: boolean;
  addCheck(name: string, check: Check): void;
  removeCheck(name: string): void;
}

const normalize = (check: Check): CheckConfig =>
  typeof check === 'function' ? { check } : check;

export const statusCode = (report: { status: ServiceStatus }) =>
  report.status === 'down' ? 503 : 200;

/**
 * Creates health, liveness and readiness probes from a set of dependency checks.
 *
 * @example
 * const health = createHealthCheck({
 *   checks: {
 *     db: () => pool.query('select 1'),
 *     cache: { check: () => redis.ping(), critical: false },
 *   },
 * });
 */
export const createHealthCheck = (options: HealthCheckOptions = {}): HealthCheck => {
  const checks = new Map<string, CheckConfig>(
    Object.entries(options.checks ?? {}).map(([name, check]) => [
      name,
      normalize(check),
    ]),
  );
  const defaultTimeout = options.timeout ?? DEFAULT_TIMEOUT;
  const cacheTtl = options.cacheTtl ?? 0;
  const exposeErrors = options.exposeErrors ?? process.env.NODE_ENV !== 'production';
  let shuttingDown = false;
  let inFlight: Promise<HealthReport> | undefined;
  let cached: { report: HealthReport; at: number } | undefined;

  const meta = () => ({
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    ...(options.version !== undefined ? { version: options.version } : {}),
  });

  const runOne = async (config: CheckConfig): Promise<CheckResult> => {
    const critical = config.critical ?? true;
    const timeout = config.timeout ?? defaultTimeout;
    const controller = new AbortController();
    const start = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (
      status: 'up' | 'down',
      extra: Partial<CheckResult> = {},
    ): CheckResult => ({
      status,
      critical,
      durationMs: Math.round(performance.now() - start),
      ...extra,
    });
    try {
      const timedOut = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new CheckTimeoutError(timeout);
          controller.abort(error);
          reject(error);
        }, timeout);
      });
      const value = await Promise.race([
        Promise.resolve().then(() => config.check(controller.signal)),
        timedOut,
      ]);
      if (value === false) return done('down', { error: 'check returned false' });
      return done(
        'up',
        value === undefined || value === true ? {} : { details: value },
      );
    } catch (err) {
      // timeouts are safe to show; other messages may contain connection strings
      const message = err instanceof Error ? err.message : String(err);
      const error =
        err instanceof CheckTimeoutError || exposeErrors ? message : 'check failed';
      return done('down', { error });
    } finally {
      clearTimeout(timer);
    }
  };

  const runAll = async (): Promise<HealthReport> => {
    const entries = [...checks];
    const results = await Promise.all(entries.map(([, config]) => runOne(config)));
    const byName: Record<string, CheckResult> = {};
    entries.forEach(([name], i) => (byName[name] = results[i] as CheckResult));
    const failed = results.filter((r) => r.status === 'down');
    const status: ServiceStatus = failed.some((r) => r.critical)
      ? 'down'
      : failed.length
        ? 'degraded'
        : 'up';
    return { status, checks: byName, ...meta() };
  };

  const run = async (): Promise<HealthReport> => {
    if (cached && performance.now() - cached.at < cacheTtl) return cached.report;
    inFlight ??= runAll()
      .then((report) => {
        cached = { report, at: performance.now() };
        return report;
      })
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  };

  const live = (): LiveReport => ({ status: 'up', ...meta() });

  const ready = async (): Promise<HealthReport> =>
    shuttingDown
      ? { status: 'down', checks: {}, shuttingDown: true, ...meta() }
      : run();

  return {
    run,
    live,
    ready,
    async probe(kind) {
      const body =
        kind === 'live' ? live() : kind === 'ready' ? await ready() : await run();
      return { statusCode: statusCode(body), body };
    },
    markShuttingDown() {
      shuttingDown = true;
    },
    get shuttingDown() {
      return shuttingDown;
    },
    addCheck(name, check) {
      checks.set(name, normalize(check));
      cached = undefined;
    },
    removeCheck(name) {
      checks.delete(name);
      cached = undefined;
    },
  };
};
