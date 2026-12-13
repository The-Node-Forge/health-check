import { matchProbe } from '../src/middleware/routes.js';

describe('matchProbe', () => {
  it.each([
    ['/health', 'health'],
    ['/health/', 'health'],
    ['/health?x=1', 'health'],
    ['/health/live', 'live'],
    ['/health/live/', 'live'],
    ['/health/ready?verbose', 'ready'],
    ['/healthz', undefined],
    ['/health/other', undefined],
    ['/', undefined],
    ['/api/health', undefined],
  ])('maps %j with the default base', (path, kind) => {
    expect(matchProbe(path)).toBe(kind);
  });

  it('supports a custom base, with or without a trailing slash', () => {
    expect(matchProbe('/status', '/status/')).toBe('health');
    expect(matchProbe('/status/ready', '/status')).toBe('ready');
    expect(matchProbe('/health', '/status')).toBeUndefined();
  });

  it('supports mounting at the root', () => {
    expect(matchProbe('/', '/')).toBe('health');
    expect(matchProbe('/live', '/')).toBe('live');
    expect(matchProbe('/ready', '')).toBe('ready');
  });
});

describe('hostile paths', () => {
  it('stays fast on paths full of slashes', () => {
    const path = `/${'/'.repeat(100_000)}x`;
    const start = performance.now();
    expect(matchProbe(path)).toBeUndefined();
    expect(matchProbe(`/health${'/'.repeat(100_000)}`)).toBe('health');
    expect(performance.now() - start).toBeLessThan(100);
  });
});
