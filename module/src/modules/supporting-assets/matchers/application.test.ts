import { describe, expect, it } from 'vitest';
import type { AssetCategory } from '../constants';
import type { AssetObservation } from '../types';
import { buildAssetIdentityIndex } from '../asset-identity';
import { normalizeApplicationName, normalizeApplicationUrl } from './application';

let seq = 0;

const observation = (overrides: Partial<AssetObservation> & { source: string, sourceAssetId: string, reportedCategoryId: AssetCategory }): AssetObservation => ({
  id: `obs-${seq++}`,
  connectorId: `connector-${overrides.source}`,
  origin: 'connector',
  reportedName: null,
  reportedSubcategoryId: null,
  reportedDescription: null,
  reportedExposure: 'unknown',
  reportedCriticality: 'unknown',
  externalReference: null,
  reportedUrl: null,
  reportedLinkedPerson: null,
  firstSeenAt: null,
  lastSeenAt: null,
  sourceLastActivityAt: new Date(0),
  ...overrides,
});

describe('normalizeApplicationUrl', () => {
  it('drops the scheme, the default port, the trailing slash and the query', () => {
    expect(normalizeApplicationUrl('HTTPS://Kibana.Acme.io:443/app/?x=1')).toBe('kibana.acme.io/app');
    expect(normalizeApplicationUrl('http://kibana.acme.io/')).toBe('kibana.acme.io');
  });

  it('reads nothing from a value that is not an absolute URL', () => {
    expect(normalizeApplicationUrl('kibana')).toBeNull();
    expect(normalizeApplicationUrl('')).toBeNull();
  });
});

describe('normalizeApplicationName', () => {
  it('keeps an address-like name, lower-cased, trailing dot dropped', () => {
    expect(normalizeApplicationName(' Kibana.Acme.IO. ')).toBe('kibana.acme.io');
    expect(normalizeApplicationName('Acme/Platform: CI')).toBe('acme/platform: ci');
  });

  it('refuses a free label', () => {
    expect(normalizeApplicationName('CI')).toBeNull();
    expect(normalizeApplicationName('Payroll portal v2.1')).toBeNull();
  });

  it('keeps the qualifier of a package path in the name', () => {
    expect(normalizeApplicationName(' Acme/App/Image-A (Container) ')).toBe('acme/app/image-a (container)');
    expect(normalizeApplicationName('Acme/app/image-a (npm)')).toBe('acme/app/image-a (npm)');
    expect(normalizeApplicationName('Acme/app/image-a')).toBe('acme/app/image-a');
  });

  it.each([
    'Payroll (container)',
    'Payroll (v2.1)',
    'Payroll portal (eu/west)',
    'kibana.acme.io (container)',
    'Acme/app image (container)',
    'Acme/app (container image)',
    'Acme/app (container) (npm)',
    'Acme/app (container) old',
    'Acme/app ()',
    'Acme/app  (container)',
    'Acme/platform: CI (nightly)',
  ])('refuses %s: not a path followed by one qualifier', (name) => {
    expect(normalizeApplicationName(name)).toBeNull();
  });
});

describe('buildAssetIdentityIndex — application family (opencrq #767)', () => {
  it('joins a web application pushed by URL onto the one OpenAEV reports by FQDN', () => {
    const openaev = observation({ source: 'openaev', sourceAssetId: 'oaev-1', reportedCategoryId: 'web_application', reportedName: 'kibana.acme.io' });
    const index = buildAssetIdentityIndex([{ assetId: 'asset-1', observation: openaev }]);

    const pushed = observation({
      source: 'xtm_one', sourceAssetId: 'xtm_one:1', origin: 'xtm_one', connectorId: null,
      reportedCategoryId: 'web_application', reportedName: 'Kibana', reportedUrl: 'https://kibana.acme.io/',
    });

    expect(index.resolve(pushed)).toBe('asset-1');
  });

  it('joins a repository on its full name', () => {
    const openaev = observation({ source: 'openaev', sourceAssetId: 'oaev-2', reportedCategoryId: 'source_code', reportedName: 'Acme/platform: CI' });
    const index = buildAssetIdentityIndex([{ assetId: 'asset-2', observation: openaev }]);

    const pushed = observation({ source: 'xtm_one', sourceAssetId: 'xtm_one:2', origin: 'xtm_one', connectorId: null, reportedCategoryId: 'source_code', reportedName: 'acme/platform: ci' });

    expect(index.resolve(pushed)).toBe('asset-2');
  });

  it('joins a package on its path and qualifier, and never on the path alone', () => {
    const named = (sourceAssetId: string, reportedName: string) => observation({ source: 'openaev', sourceAssetId, reportedCategoryId: 'source_code', reportedName });
    const index = buildAssetIdentityIndex([
      { assetId: 'container', observation: named('oaev-6', 'Acme/app/image-a (container)') },
      { assetId: 'npm', observation: named('oaev-7', 'Acme/app/image-a (npm)') },
    ]);
    const resolve = (reportedName: string) => index.resolve(observation({ source: 'xtm_one', sourceAssetId: 'xtm_one:3', origin: 'xtm_one', connectorId: null, reportedCategoryId: 'source_code', reportedName }));

    expect(resolve('acme/app/image-a (container)')).toBe('container');
    expect(resolve('acme/app/image-a (npm)')).toBe('npm');
    expect(resolve('acme/app/image-a (maven)')).toBeUndefined();
    expect(resolve('acme/app/image-a')).toBeUndefined();
  });

  it('never joins across categories, nor on a free label', () => {
    const repository = observation({ source: 'openaev', sourceAssetId: 'oaev-3', reportedCategoryId: 'source_code', reportedName: 'acme.io' });
    const label = observation({ source: 'openaev', sourceAssetId: 'oaev-4', reportedCategoryId: 'web_application', reportedName: 'Portal' });
    const index = buildAssetIdentityIndex([
      { assetId: 'asset-3', observation: repository },
      { assetId: 'asset-4', observation: label },
    ]);

    expect(index.resolve(observation({ source: 'x', sourceAssetId: 'x-1', reportedCategoryId: 'web_application', reportedName: 'acme.io' }))).toBeUndefined();
    expect(index.resolve(observation({ source: 'x', sourceAssetId: 'x-2', reportedCategoryId: 'web_application', reportedName: 'Portal' }))).toBeUndefined();
  });

  it('refuses a name match when both sides carry URLs that disagree', () => {
    const first = observation({ source: 'openaev', sourceAssetId: 'oaev-5', reportedCategoryId: 'web_application', reportedName: 'app.acme.io', reportedUrl: 'https://app.acme.io/eu' });
    const index = buildAssetIdentityIndex([{ assetId: 'asset-5', observation: first }]);

    const other = observation({ source: 'x', sourceAssetId: 'x-3', reportedCategoryId: 'web_application', reportedName: 'app.acme.io', reportedUrl: 'https://app.acme.io/us' });

    expect(index.resolve(other)).toBeUndefined();
  });
});
