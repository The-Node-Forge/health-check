/** Runs a dependency check. Throw, reject or return `false` to report it as down. */
export type CheckFn = (signal: AbortSignal) => unknown;

export interface CheckConfig {
  check: CheckFn;
  /** A failing critical check makes the service `down` (503); others make it `degraded`. Defaults to true. */
  critical?: boolean;
  /** Timeout in ms for this check. */
  timeout?: number;
}

export type Check = CheckFn | CheckConfig;

export type ServiceStatus = 'up' | 'degraded' | 'down';

export interface CheckResult {
  status: 'up' | 'down';
  critical: boolean;
  durationMs: number;
  /** Why it failed. Hidden in production unless `exposeErrors` is set. */
  error?: string;
  /** Whatever the check returned, when it isn't `undefined` or `true`. */
  details?: unknown;
}

export interface HealthReport {
  status: ServiceStatus;
  checks: Record<string, CheckResult>;
  /** Process uptime in seconds. */
  uptime: number;
  timestamp: string;
  version?: string;
  /** Set on readiness reports while shutting down. */
  shuttingDown?: boolean;
}

export interface LiveReport {
  status: 'up';
  uptime: number;
  timestamp: string;
  version?: string;
}

export interface HealthCheckOptions {
  checks?: Record<string, Check>;
  /** Default per-check timeout in ms. Defaults to 3000. */
  timeout?: number;
  /** Reuse a report for this many ms. Defaults to 0; concurrent calls always share one run. */
  cacheTtl?: number;
  /** Include error messages in reports. Defaults to true unless NODE_ENV is production. */
  exposeErrors?: boolean;
  /** Reported as `version`, e.g. your package or build version. */
  version?: string;
}

export type ProbeKind = 'health' | 'live' | 'ready';
