import nconf from 'nconf';
import { afterEach, describe, expect, it } from 'vitest';
import { envStoreOptions } from './config-env';
import { configSchema } from './config-schema';

const TENANT_ID = '01a043da-ff47-72c2-aaa4-7da56d85c83e';

const base = {
  healthcheck_http_server: { port: 8080 },
  process_manager: { profile: 'default', heartbeat_timeout: 1000 },
  xtm_one: { url: 'https://xtm-one.example.com', token: 'registration-token', platform_url: 'https://opencrq.example.com' },
};

const loadFromEnv = (env: Record<string, string>) => {
  const store = new nconf.Provider();
  const saved = { ...process.env };
  Object.assign(process.env, env);
  try {
    store.env(envStoreOptions);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- raw nconf output is untyped by construction
    return store.get() as Record<string, unknown>;
  } finally {
    for (const key of Object.keys(env)) {
      if (key in saved) {
        process.env[key] = saved[key];
      } else {
        delete process.env[key];
      }
    }
  }
};

const parse = (env: Record<string, string>) => {
  const raw = loadFromEnv(env);
  return configSchema.parse({ ...base, ...raw });
};

describe('environment variables set to an empty string', () => {
  afterEach(() => {
    delete process.env.XTM__OPENAEV_URL;
  });

  it('are dropped like absent variables', () => {
    const loaded = loadFromEnv({ XTM__OPENAEV_URL: '', ZZ_PROBE__A: 'x' });
    expect(loaded.xtm).toBeUndefined();
    expect(loaded.zz_probe).toEqual({ a: 'x' });
  });

  it('keep a variable that is really set', () => {
    const loaded = loadFromEnv({ XTM__OPENAEV_URL: 'https://openaev.example.com' });
    expect(loaded.xtm).toEqual({ openaev_url: 'https://openaev.example.com' });
  });

  it('parse like absent variables for an optional URL', () => {
    expect(parse({ [`CONNECTORS__OPENCTI__${TENANT_ID}__URL`]: '' })).toEqual(parse({}));
  });

  it('parse like absent variables for an optional nested connector key', () => {
    const env = { [`CONNECTORS__OPENAEV__${TENANT_ID}__URL`]: '', [`CONNECTORS__OPENAEV__${TENANT_ID}__TOKEN`]: '' };
    expect(parse(env)).toEqual(parse({}));
  });

  it('keep the validation of a connector URL that is really set', () => {
    expect(() => parse({ [`CONNECTORS__OPENAEV__${TENANT_ID}__URL`]: 'not a url', [`CONNECTORS__OPENAEV__${TENANT_ID}__TOKEN`]: 't' })).toThrow();
  });

  it('apply the default of a number', () => {
    const loaded = parse({ RECOMPUTE__DEBOUNCE_FACTOR: '' });
    expect(loaded).toEqual(parse({}));
  });

  it('apply the default of a boolean', () => {
    expect(parse({ PLATFORM__RESET_ON_VERSION_CHANGE: '' })).toEqual(parse({}));
  });

  it('apply the default of a UUID', () => {
    expect(parse({ INITIAL_TENANT__ID: '' })).toEqual(parse({}));
  });

  it('keep an empty Postgres password, which a server that trusts its clients accepts', () => {
    const postgres = { POSTGRES__DATABASE: 'db', POSTGRES__USER: 'u', POSTGRES__HOST: 'h', POSTGRES__PORT: '5432' };
    expect(parse({ ...postgres, POSTGRES__PASSWORD: '' }).postgres?.password).toBe('');
  });

  it('keep an empty dataset URL, which turns the Default Threats connector off', () => {
    const loaded = parse({ CONNECTORS__DEFAULT_THREATS__DATASET_URL: '' });
    expect(loaded.connectors?.default_threats).toEqual({ dataset_url: '' });
  });
});
