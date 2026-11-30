import type { AddressInfo } from 'node:net';
import { request as httpRequest } from 'node:http';
import { createServer as createHttpsServer, get as httpsGet } from 'node:https';
import { connect } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlainHttpRedirectOptions } from './plain-http-redirect';
import { createTestXtmCa } from '../../features/edition/xtm-license-fixtures';
import { redirectPlainHttpOnHttpsPort } from './plain-http-redirect';

const { certificatePem, privateKey } = createTestXtmCa('localhost');
const credentials = { key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), cert: certificatePem };

const servers: Array<ReturnType<typeof createHttpsServer>> = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map(async (server) => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  })));
});

const startServer = async (options: PlainHttpRedirectOptions = {}) => {
  const warn = vi.fn<(message: string, data: Record<string, unknown>) => void>();
  const server = createHttpsServer(credentials, (_request, response) => response.end('served over TLS'));
  redirectPlainHttpOnHttpsPort(server, warn, options);
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a TCP server listening on a port has an AddressInfo
  const { port } = server.address() as AddressInfo;
  return { port, warn };
};

const plainRequest = async (port: number, { method = 'GET', path = '/', host }: { method?: string, path?: string, host: string }) =>
  new Promise<{ status?: number, location?: string, connection?: string }>((resolve, reject) => {
    httpRequest({ host: '127.0.0.1', port, method, path, headers: { host } }, (response) => {
      response.resume();
      resolve({ status: response.statusCode, location: response.headers.location, connection: response.headers.connection });
    }).once('error', reject).end(method === 'POST' ? '{"a":1}' : undefined);
  });

const rawExchange = async (port: number, payload: string) => new Promise<string>((resolve, reject) => {
  const socket = connect(port, '127.0.0.1', () => socket.end(payload));
  let received = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    received += chunk;
  });
  socket.once('end', () => resolve(received));
  socket.once('error', reject);
});

describe('redirectPlainHttpOnHttpsPort', () => {
  it('redirects a plain HTTP request to the same Host, path and query over https', async () => {
    const { port } = await startServer();

    const response = await plainRequest(port, { host: `192.168.1.19:${port}`, path: '/dashboard?tab=risks' });

    expect(response).toEqual({ status: 308, location: `https://192.168.1.19:${port}/dashboard?tab=risks`, connection: 'close' });
  });

  it('keeps a POST a redirect, which a 308 tells the client to repeat with its method and body', async () => {
    const { port } = await startServer();

    const response = await plainRequest(port, { method: 'POST', host: 'opencrq.example', path: '/trpc/x' });

    expect(response).toMatchObject({ status: 308, location: 'https://opencrq.example/trpc/x' });
  });

  it('still serves TLS on the same port', async () => {
    const { port, warn } = await startServer();

    const body = await new Promise<string>((resolve, reject) => {
      httpsGet({ host: '127.0.0.1', port, path: '/', ca: certificatePem, servername: 'localhost' }, (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          text += chunk;
        });
        response.once('end', () => resolve(text));
      }).once('error', reject);
    });

    expect(body).toBe('served over TLS');
    expect(warn).not.toHaveBeenCalled();
  });

  it('answers a plain-text 400 when there is no Host header to redirect to, and warns without naming an address', async () => {
    const { port, warn } = await startServer();

    const response = await rawExchange(port, 'GET / HTTP/1.0\r\n\r\n');

    expect(response).toMatch(/^HTTP\/1\.1 400 /);
    expect(response).toContain('This address requires HTTPS.');
    expect(warn).toHaveBeenCalledWith(
      'A plain HTTP request without a usable Host header reached the HTTPS port: this port must be opened over https. A proxy or an ingress in front of OpenCRQ must reach it over HTTPS too',
      expect.objectContaining({ address: null }),
    );
  });

  it('answers a 400 rather than redirecting to a Host header that is not a host', async () => {
    const { port } = await startServer();

    const response = await rawExchange(port, 'GET / HTTP/1.1\r\nHost: evil.example/@x\r\n\r\n');

    expect(response).toMatch(/^HTTP\/1\.1 400 /);
  });

  it('warns once per address, then stays silent until five minutes have passed', async () => {
    let clock = 1_000_000;
    const { port, warn } = await startServer({ now: () => clock });

    await plainRequest(port, { host: 'opencrq.example' });
    await plainRequest(port, { host: 'opencrq.example' });
    await plainRequest(port, { host: 'other.example' });

    expect(warn.mock.calls.map(([, data]) => data.address)).toEqual(['opencrq.example', 'other.example']);
    expect(warn.mock.calls[0][0]).toBe('A plain HTTP request reached the HTTPS port at opencrq.example: open https://opencrq.example instead. A proxy or an ingress in front of OpenCRQ must reach it over HTTPS too');

    clock += 5 * 60_000;
    await plainRequest(port, { host: 'opencrq.example' });

    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('closes a connection that sends no byte within the first-byte timeout', async () => {
    const { port } = await startServer({ firstByteTimeoutMs: 50 });

    const closedAfterMs = await new Promise<number>((resolve, reject) => {
      const openedAt = Date.now();
      const socket = connect(port, '127.0.0.1');
      socket.once('close', () => resolve(Date.now() - openedAt));
      socket.once('error', reject);
    });

    expect(closedAfterMs).toBeLessThan(5_000);
  });
});
