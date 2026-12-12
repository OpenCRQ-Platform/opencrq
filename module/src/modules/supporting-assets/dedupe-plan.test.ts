import { describe, expect, it } from 'vitest';
import type { AssetCategory } from './constants';
import type { AssetObservation } from './types';
import type { DedupeAsset } from './dedupe-plan';
import { planAssetDedupe } from './dedupe-plan';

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

const asset = (id: string, day: number, connectorObserved: boolean, observations: Array<AssetObservation>): DedupeAsset => ({
  id, createdAt: new Date(Date.UTC(2026, 10, day)), connectorObserved, observations,
});

describe('planAssetDedupe (opencrq #767)', () => {
  it('folds the pushed copy of a web application into the older OpenAEV asset', () => {
    const plan = planAssetDedupe([
      asset('pushed', 30, false, [observation({ source: 'xtm_one', sourceAssetId: 'xtm_one:1', origin: 'xtm_one', connectorId: null, reportedCategoryId: 'web_application', reportedName: 'kibana.acme.io', reportedUrl: 'https://kibana.acme.io' })]),
      asset('openaev', 21, true, [observation({ source: 'openaev', sourceAssetId: 'oaev-1', reportedCategoryId: 'web_application', reportedName: 'kibana.acme.io' })]),
    ]);

    expect(plan).toEqual([{ survivorId: 'openaev', duplicateIds: ['pushed'] }]);
  });

  it('keeps a connector-observed asset as survivor even when a pushed-only one is older', () => {
    const plan = planAssetDedupe([
      asset('pushed', 1, false, [observation({ source: 'xtm_one', sourceAssetId: 'xtm_one:2', origin: 'xtm_one', connectorId: null, reportedCategoryId: 'source_code', reportedName: 'acme/platform: ci' })]),
      asset('openaev', 21, true, [observation({ source: 'openaev', sourceAssetId: 'oaev-2', reportedCategoryId: 'source_code', reportedName: 'Acme/platform: CI' })]),
    ]);

    expect(plan).toEqual([{ survivorId: 'openaev', duplicateIds: ['pushed'] }]);
  });

  it('plans nothing for assets nothing joins, and nothing on a second run', () => {
    const assets = [
      asset('a', 1, true, [observation({ source: 'openaev', sourceAssetId: 'a', reportedCategoryId: 'web_application', reportedName: 'a.acme.io' })]),
      asset('b', 2, true, [observation({ source: 'openaev', sourceAssetId: 'b', reportedCategoryId: 'web_application', reportedName: 'b.acme.io' })]),
    ];

    expect(planAssetDedupe(assets)).toEqual([]);
  });

  it('folds the pushed host copies into the OpenAEV hosts of the same hostname (opencrq #769)', () => {
    const host = (hostname: string, source: string, extra: Partial<Omit<AssetObservation, 'source'>> = {}) => observation({
      source,
      sourceAssetId: `${source}:${hostname}`,
      reportedCategoryId: 'host',
      properties: {
        family: 'machine', hostname, ipAddresses: [], macAddresses: [], seenIp: null, hardwareUuid: null, directoryDeviceId: null,
        cloudVmId: null, cloudResourceId: null, cloudProvider: null, cloudNativeType: null, cloudRegion: null, platform: null,
        arch: null, vendor: null, model: null, operatingSystem: null, osVersion: null, isEol: null,
        agentExternalReference: null, agentExecutorType: null,
      },
      ...extra,
    });
    const pushed = (hostname: string) => host(hostname, 'xtm_one', { origin: 'xtm_one', connectorId: null });
    const plan = planAssetDedupe([
      asset('01a26620-f148-74f0-b9ee-67d39ebc9a61', 11, false, [pushed('worker-020.apac-au.filigran.io')]),
      asset('01a1ffdc-6ef8-7c7f-976c-3aa4f061d371', 1, true, [host('worker-020.apac-au.filigran.io', 'openaev')]),
      asset('01a26620-f147-734e-bb9b-dec132545b78', 11, false, [pushed('air-dmz.dev.filigran.io')]),
      asset('01a1ffdc-6265-7e31-8e03-326a7452b641', 1, true, [host('air-dmz.dev.filigran.io', 'openaev')]),
      asset('01a26620-f147-734e-bb9b-dec33ea864d9', 11, false, [pushed('air-secure.dev.filigran.io')]),
      asset('01a1ffdc-6265-7e31-8e03-32ca0447b518', 1, true, [host('air-secure.dev.filigran.io', 'openaev')]),
      asset('01a26620-f148-74f0-b9ee-6825b7838be2', 11, false, [pushed('Arslans-MacBook-Air')]),
      asset('01a1ffdc-6263-0000-0000-0a72df635bdc', 1, true, [host('Arslans-MacBook-Air', 'openaev')]),
    ]);

    expect([...plan].sort((a, b) => a.survivorId.localeCompare(b.survivorId))).toEqual([
      { survivorId: '01a1ffdc-6263-0000-0000-0a72df635bdc', duplicateIds: ['01a26620-f148-74f0-b9ee-6825b7838be2'] },
      { survivorId: '01a1ffdc-6265-7e31-8e03-326a7452b641', duplicateIds: ['01a26620-f147-734e-bb9b-dec132545b78'] },
      { survivorId: '01a1ffdc-6265-7e31-8e03-32ca0447b518', duplicateIds: ['01a26620-f147-734e-bb9b-dec33ea864d9'] },
      { survivorId: '01a1ffdc-6ef8-7c7f-976c-3aa4f061d371', duplicateIds: ['01a26620-f148-74f0-b9ee-67d39ebc9a61'] },
    ]);
  });

  it('joins three copies into one survivor', () => {
    const name = (id: string, source: string) => observation({ source, sourceAssetId: id, reportedCategoryId: 'web_application', reportedName: 'app.acme.io' });
    const plan = planAssetDedupe([
      asset('c', 3, false, [name('c', 'xtm_one')]),
      asset('a', 1, true, [name('a', 'openaev')]),
      asset('b', 2, true, [name('b', 'other')]),
    ]);

    expect(plan).toEqual([{ survivorId: 'a', duplicateIds: ['b', 'c'] }]);
  });
});
