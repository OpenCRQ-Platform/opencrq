import { X509Certificate } from 'node:crypto';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import { createServer } from 'node:net';
import { TLSSocket } from 'node:tls';
import { describe, expect, it, vi } from 'vitest';
import { createTestXtmCa } from '../../features/edition/xtm-license-fixtures';
import { listEngines } from '../engines-manager';
import './http-server-engine'; // side-effect: registers the http-server engine

const mockedConfig = vi.hoisted((): { httpServer: Record<string, unknown> | undefined } => ({ httpServer: undefined }));

// vi.mock is hoisted by vitest before any import is resolved, so the mock is
// active when http-server-engine loads and calls config().
vi.mock('../../config', () => ({
  config: vi.fn(() => ({ http_server: mockedConfig.httpServer })),
  pmConfig: { inDev: false },
  getProcessName: vi.fn(() => 'test'),
}));

// Prevent db-engine from running buildPgConnectionConfig() at module load —
// this test is not concerned with the DB layer.
vi.mock('../db', () => ({
  dbEngine: { db: {}, checkConnection: vi.fn(() => true) },
}));

const startEngine = async () => {
  const engine = listEngines().find(({ key }) => key === 'http-server');
  expect(engine).toBeDefined();
  return engine!.start(new AbortController().signal);
};

const freePort = async (): Promise<number> => new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const address = probe.address();
    probe.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(new Error('no port'))));
  });
});

const fetchRobots = async (
  get: typeof httpGet | typeof httpsGet,
  url: string,
  trustedCertificate?: string,
): Promise<{ statusCode?: number, peerFingerprint?: string, location?: string }> => new Promise((resolve, reject) => {
  get(url, trustedCertificate ? { ca: trustedCertificate, servername: 'localhost' } : {}, (response) => {
    const { socket, statusCode, headers: { location } } = response;
    const peerFingerprint = socket instanceof TLSSocket ? socket.getPeerCertificate().fingerprint256 : undefined;
    response.resume();
    resolve({ statusCode, peerFingerprint, ...(location ? { location } : {}) });
  }).once('error', reject);
});

describe('http-server-engine', () => {
  it('returns a no-op handler when http_server config is absent', async () => {
    mockedConfig.httpServer = undefined;

    const handler = await startEngine();

    expect(handler).toEqual({});
  });

  it('serves plain HTTP when no certificate is configured', async () => {
    const port = await freePort();
    mockedConfig.httpServer = { host: '127.0.0.1', port, max_response_items: 1 };
    const { onEnginesStarted, stop } = await startEngine();
    await onEnginesStarted?.();

    try {
      const response = await fetchRobots(httpGet, `http://127.0.0.1:${port}/robots.txt`);

      expect(response).toEqual({ statusCode: 200, peerFingerprint: undefined });
    } finally {
      await stop?.();
    }
  });

  it('serves HTTPS with the configured certificate when a key and a certificate are given, and redirects plain HTTP on that port', async () => {
    const { certificatePem, privateKey } = createTestXtmCa('localhost');
    const port = await freePort();
    mockedConfig.httpServer = {
      host: '127.0.0.1',
      port,
      max_response_items: 1,
      https_cert: { key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), crt: certificatePem },
    };
    const { onEnginesStarted, stop } = await startEngine();
    await onEnginesStarted?.();

    try {
      const response = await fetchRobots(httpsGet, `https://127.0.0.1:${port}/robots.txt`, certificatePem);

      expect(response).toEqual({ statusCode: 200, peerFingerprint: new X509Certificate(certificatePem).fingerprint256 });
      expect(await fetchRobots(httpGet, `http://127.0.0.1:${port}/robots.txt`))
        .toEqual({ statusCode: 308, location: `https://127.0.0.1:${port}/robots.txt` });
    } finally {
      await stop?.();
    }
  });
});
