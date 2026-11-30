import { fromError, newError } from '@app/utils';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createSecureContext } from 'node:tls';
import { HTTPS_CRT_ENV, HTTPS_KEY_ENV } from '../../config-schema';

const PEM_PREFIX = '-----BEGIN';

const readPemOrPath = (value: string, envVar: string): string => {
  if (value.startsWith(PEM_PREFIX)) {
    return value;
  }
  try {
    return readFileSync(value, 'utf8');
  } catch (error) {
    throw fromError(error, `${envVar} is neither PEM content nor a readable file`, { path: value });
  }
};

/**
 * Reads the key and certificate the app server serves HTTPS with, each given as PEM content or a
 * file path. Returns `undefined` when neither is set. Throws, naming the setting, when one cannot
 * be read or parsed, or when the certificate does not match the key.
 */
export const loadHttpsCredentials = (httpsCert: { key?: string, crt?: string } | undefined): { key: string, cert: string } | undefined => {
  if (!httpsCert?.key || !httpsCert.crt) {
    return undefined;
  }
  const key = readPemOrPath(httpsCert.key, HTTPS_KEY_ENV);
  const cert = readPemOrPath(httpsCert.crt, HTTPS_CRT_ENV);

  let privateKey;
  try {
    privateKey = createPrivateKey(key);
  } catch (error) {
    throw fromError(error, `${HTTPS_KEY_ENV} is not an unencrypted PEM private key`);
  }
  let certificate;
  try {
    certificate = new X509Certificate(cert);
    // X509Certificate reads the leaf alone: the context also parses the intermediates after it.
    createSecureContext({ cert });
  } catch (error) {
    throw fromError(error, `${HTTPS_CRT_ENV} is not a PEM certificate or chain`);
  }
  if (!certificate.checkPrivateKey(privateKey)) {
    throw newError(`${HTTPS_CRT_ENV} does not match the private key of ${HTTPS_KEY_ENV}`, { subject: certificate.subject });
  }
  return { key, cert };
};
