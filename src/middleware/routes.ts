import type { ProbeKind } from '../types.js';

export interface RouteOptions {
  /** Base path. `${path}`, `${path}/live` and `${path}/ready` are served. Defaults to `/health`. */
  path?: string;
}

export const HEADERS = {
  'content-type': 'application/json',
  'cache-control': 'no-store',
};

/** Maps a request path to a probe, ignoring query strings and a trailing slash. */
/** Removes trailing slashes without a regex, since paths come from requests. */
export const trimSlashes = (value: string) => {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end--;
  return value.slice(0, end);
};

export const matchProbe = (
  pathname: string,
  base = '/health',
): ProbeKind | undefined => {
  const clean = trimSlashes(pathname.split('?')[0]!) || '/';
  const root = trimSlashes(base);
  if (clean === (root || '/')) return 'health';
  if (clean === `${root}/live`) return 'live';
  if (clean === `${root}/ready`) return 'ready';
  return undefined;
};

export const isReadMethod = (method: string | undefined) =>
  method === 'GET' || method === 'HEAD';
