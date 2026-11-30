import type { Server as HttpsServer } from 'node:https';
import type { Socket } from 'node:net';
import type { WarningThrottleOptions } from './warning-throttle';
import { createServer } from 'node:http';
import { createWarningThrottle } from './warning-throttle';

const TLS_HANDSHAKE_RECORD = 0x16;
// Node's own TLS `handshakeTimeout`, so a connection that never sends a byte is held no longer than one that stalls its handshake.
const FIRST_BYTE_TIMEOUT_MS = 120_000;
const HOST_PATTERN = /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;

type Warn = (message: string, data: Record<string, unknown>) => void;

const PROXY_HINT = 'A proxy or an ingress in front of OpenCRQ must reach it over HTTPS too';

export interface PlainHttpRedirectOptions extends WarningThrottleOptions {
  firstByteTimeoutMs?: number,
}

/**
 * Makes the HTTPS server answer a plain HTTP request on its port with a 308 to the same Host and
 * path over https (a 400 without a usable Host header) instead of dropping the connection without
 * a byte, and logs a warning at most once per address every five minutes (`createWarningThrottle`).
 * The first byte of each connection tells the two apart, so the server's own `connection` listeners
 * are replaced: call it once, before the server listens. A connection that sends no byte within
 * `firstByteTimeoutMs` is closed.
 */
export const redirectPlainHttpOnHttpsPort = (
  server: HttpsServer,
  warn: Warn,
  { firstByteTimeoutMs = FIRST_BYTE_TIMEOUT_MS, ...throttleOptions }: PlainHttpRedirectOptions = {},
): void => {
  const claimWarning = createWarningThrottle(throttleOptions);
  const warnPlainHttp = (host: string | undefined, remoteAddress: string | undefined): void => {
    if (!claimWarning(host ?? '')) {
      return;
    }
    warn(
      host
        ? `A plain HTTP request reached the HTTPS port at ${host}: open https://${host} instead. ${PROXY_HINT}`
        : `A plain HTTP request without a usable Host header reached the HTTPS port: this port must be opened over https. ${PROXY_HINT}`,
      { address: host ?? null, remoteAddress },
    );
  };

  const redirector = createServer((request, response) => {
    const { host } = request.headers;
    const usableHost = host !== undefined && HOST_PATTERN.test(host) ? host : undefined;
    warnPlainHttp(usableHost, request.socket.remoteAddress);
    response.setHeader('Connection', 'close');
    if (!usableHost) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('This address requires HTTPS.\n');
      return;
    }
    const path = request.url?.startsWith('/') ? request.url : '/';
    response.writeHead(308, { Location: `https://${usableHost}${path}` }).end();
  });

  const tlsConnectionListeners = server.listeners('connection');
  server.removeAllListeners('connection');
  server.on('connection', (socket: Socket) => {
    const drop = () => socket.destroy();
    socket.setTimeout(firstByteTimeoutMs);
    socket.once('timeout', drop);
    socket.once('error', drop);
    socket.once('data', (chunk: Buffer) => {
      socket.pause();
      socket.setTimeout(0);
      socket.removeListener('timeout', drop);
      socket.removeListener('error', drop);
      socket.unshift(chunk);
      // Left paused on the TLS side: the TLS socket takes the unshifted chunk and reads the handle
      // itself, and a flowing plain socket would never hand it the handshake.
      if (chunk[0] === TLS_HANDSHAKE_RECORD) {
        tlsConnectionListeners.forEach((listener) => {
          listener.call(server, socket);
        });
      } else {
        redirector.emit('connection', socket);
        socket.resume();
      }
    });
  });
};
