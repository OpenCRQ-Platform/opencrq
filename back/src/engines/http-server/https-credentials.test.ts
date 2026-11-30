import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createTestXtmCa } from '../../features/edition/xtm-license-fixtures';
import { loadHttpsCredentials } from './https-credentials';

const selfSignedPair = () => {
  const { certificatePem, privateKey } = createTestXtmCa('localhost');
  return { crt: certificatePem, key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
};

const directory = mkdtempSync(join(tmpdir(), 'opencrq-https-'));
afterAll(() => rmSync(directory, { recursive: true, force: true }));

const writePem = (fileName: string, content: string): string => {
  const path = join(directory, fileName);
  writeFileSync(path, content);
  return path;
};

const errorOf = (load: () => unknown): string => {
  try {
    load();
  } catch (error) {
    return String(error);
  }
  throw new Error('expected loadHttpsCredentials to throw');
};

describe('loadHttpsCredentials', () => {
  it('returns nothing when no certificate is configured', () => {
    expect(loadHttpsCredentials(undefined)).toBeUndefined();
    expect(loadHttpsCredentials({})).toBeUndefined();
  });

  it('takes the key and certificate as PEM content', () => {
    const pair = selfSignedPair();

    expect(loadHttpsCredentials(pair)).toEqual({ key: pair.key, cert: pair.crt });
  });

  it('takes the key and certificate as file paths', () => {
    const pair = selfSignedPair();

    const credentials = loadHttpsCredentials({ key: writePem('tls.key', pair.key), crt: writePem('tls.crt', pair.crt) });

    expect(credentials).toEqual({ key: pair.key, cert: pair.crt });
  });

  it('names the key setting when its path cannot be read', () => {
    const pair = selfSignedPair();

    const message = errorOf(() => loadHttpsCredentials({ key: join(directory, 'missing.key'), crt: pair.crt }));

    expect(message).toContain('HTTP_SERVER__HTTPS_CERT__KEY is neither PEM content nor a readable file');
  });

  it('names the key setting when its content is not a private key', () => {
    const pair = selfSignedPair();

    const message = errorOf(() => loadHttpsCredentials({ key: pair.crt, crt: pair.crt }));

    expect(message).toContain('HTTP_SERVER__HTTPS_CERT__KEY is not an unencrypted PEM private key');
  });

  it('names the certificate setting when its content is not a certificate', () => {
    const pair = selfSignedPair();

    const message = errorOf(() => loadHttpsCredentials({ key: pair.key, crt: '-----BEGIN CERTIFICATE-----\nnot base64\n-----END CERTIFICATE-----\n' }));

    expect(message).toContain('HTTP_SERVER__HTTPS_CERT__CRT is not a PEM certificate or chain');
  });

  it('names the certificate setting when an intermediate after a valid certificate is malformed', () => {
    const pair = selfSignedPair();
    const brokenIntermediate = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n';

    const message = errorOf(() => loadHttpsCredentials({ key: pair.key, crt: `${pair.crt}${brokenIntermediate}` }));

    expect(message).toContain('HTTP_SERVER__HTTPS_CERT__CRT is not a PEM certificate or chain');
  });

  it('takes a certificate followed by its chain', () => {
    const pair = selfSignedPair();
    const chain = `${pair.crt}${selfSignedPair().crt}`;

    expect(loadHttpsCredentials({ key: pair.key, crt: chain })).toEqual({ key: pair.key, cert: chain });
  });

  it('refuses a certificate issued for another key', () => {
    const message = errorOf(() => loadHttpsCredentials({ key: selfSignedPair().key, crt: selfSignedPair().crt }));

    expect(message).toContain('HTTP_SERVER__HTTPS_CERT__CRT does not match the private key of HTTP_SERVER__HTTPS_CERT__KEY');
  });
});
