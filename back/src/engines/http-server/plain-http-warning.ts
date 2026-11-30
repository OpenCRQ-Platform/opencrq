import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyRequest } from 'fastify';

const WARNING_INTERVAL_MS = 5 * 60_000;
// The Host header is the client's to choose: without a cap, varying it would grow the map without bound.
const MAX_TRACKED_ADDRESSES = 1_000;

/** The hosts a browser treats as a secure context over plain HTTP, where sign-in still works. */
const isLoopbackHost = (hostname: string): boolean => {
  const host = hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1');
  return host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);
};

const firstHeaderValue = (value: string | Array<string> | undefined): string | undefined => {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(',')[0]?.trim().toLowerCase() || undefined;
};

/** A missing `X-Forwarded-Proto` counts as plain HTTP: no proxy terminated TLS in front. */
export const isPlainHttpPageRequest = (req: Pick<FastifyRequest, 'hostname' | 'headers' | 'raw'>): boolean => {
  if (isLoopbackHost(req.hostname)) {
    return false;
  }
  if ('encrypted' in req.raw.socket && req.raw.socket.encrypted) {
    return false;
  }
  return firstHeaderValue(req.headers['x-forwarded-proto']) !== 'https';
};

export interface SpaOptions {
  root: string,
  logWarn: (message: string, meta?: Record<string, unknown>) => void,
  expectedAddress: string | undefined,
  now?: () => number,
  intervalMs?: number,
  maxTrackedAddresses?: number,
}

/**
 * Serves the single-page app (its files, and `index.html` for any other path), and logs a warning
 * when its page is served over plain HTTP at a non-loopback address, at most once per address every
 * `intervalMs`. The CSP's `upgrade-insecure-requests` sends such a page's scripts to `https://`, so
 * it stays blank and this line is the operator's only trace of it.
 */
export const registerSpaWithPlainHttpWarning = (server: FastifyInstance, options: SpaOptions): void => {
  const {
    root, logWarn, expectedAddress, now = Date.now, intervalMs = WARNING_INTERVAL_MS, maxTrackedAddresses = MAX_TRACKED_ADDRESSES,
  } = options;
  const lastWarnedAt = new Map<string, number>();

  const claimWarning = (address: string): boolean => {
    const at = now();
    const previous = lastWarnedAt.get(address);
    if (previous !== undefined && at - previous < intervalMs) {
      return false;
    }
    if (previous === undefined && lastWarnedAt.size >= maxTrackedAddresses) {
      lastWarnedAt.forEach((warnedAt, key) => {
        if (at - warnedAt >= intervalMs) {
          lastWarnedAt.delete(key);
        }
      });
      if (lastWarnedAt.size >= maxTrackedAddresses) {
        return false;
      }
    }
    lastWarnedAt.set(address, at);
    return true;
  };

  const warn = (req: FastifyRequest): void => {
    const address = `http://${req.host}`;
    if (!claimWarning(address)) {
      return;
    }
    const configured = expectedAddress ? ` (configured address: ${expectedAddress})` : '';
    logWarn(
      `OpenCRQ was opened at ${address}: it must be served over HTTPS${configured}. The page stays blank for this user. `
      + 'If a proxy terminates TLS in front of OpenCRQ, it must send X-Forwarded-Proto.',
      { address, expectedAddress },
    );
  };

  // Encapsulated, so the hook sees only the app's replies and never an API route's HTML body. On the
  // reply rather than in the fallback alone: fastify-static serves `/` itself.
  server.register(async (spa) => {
    spa.addHook('onSend', async (req, reply) => {
      if (req.method === 'GET' && String(reply.getHeader('content-type') ?? '').startsWith('text/html') && isPlainHttpPageRequest(req)) {
        warn(req);
      }
    });
    await spa.register(fastifyStatic, { root });
    spa.setNotFoundHandler((_req, reply) => reply.sendFile('index.html'));
  });
};
