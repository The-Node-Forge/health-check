import { connect } from 'node:net';

import type { CheckFn } from './types.js';

export interface HttpCheckOptions {
  /** Status codes that count as healthy. Defaults to any 2xx. */
  expectStatus?: number | number[];
  method?: string;
  headers?: Record<string, string>;
  fetch?: typeof globalThis.fetch;
}

/**
 * Checks that an HTTP endpoint responds with an expected status.
 *
 * @example
 * checks: { payments: httpCheck('https://payments.internal/health') }
 */
export const httpCheck =
  (url: string | URL, options: HttpCheckOptions = {}): CheckFn =>
  async (signal) => {
    const res = await (options.fetch ?? globalThis.fetch)(url, {
      method: options.method ?? 'GET',
      headers: options.headers,
      signal,
    });
    await res.body?.cancel().catch(() => undefined);
    const expected = options.expectStatus;
    const ok =
      expected === undefined
        ? res.ok
        : (Array.isArray(expected) ? expected : [expected]).includes(res.status);
    if (!ok) throw new Error(`unexpected status ${res.status}`);
    return { statusCode: res.status };
  };

/**
 * Checks that a TCP port accepts connections, e.g. a database or cache.
 *
 * @example
 * checks: { redis: tcpCheck('localhost', 6379) }
 */
export const tcpCheck =
  (host: string, port: number): CheckFn =>
  (signal) =>
    new Promise<void>((resolve, reject) => {
      const socket = connect({ host, port });
      const onAbort = () => {
        socket.destroy();
        reject(signal.reason);
      };
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      socket.once('connect', () => {
        signal.removeEventListener('abort', onAbort);
        socket.end();
        resolve();
      });
      socket.once('error', (err) => {
        signal.removeEventListener('abort', onAbort);
        socket.destroy();
        reject(err);
      });
    });
