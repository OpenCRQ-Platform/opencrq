import { describe, expect, it } from 'vitest';
import type { AssetCategory } from './constants';
import type { AssetObservation } from './types';
import type { SameAsAsset } from './same-as-groups';
import { planSameAsGroups, sameAsRefusal } from './same-as-groups';

const record = (key: string, assetId: string) => ({ key: `openaev::${key}`, assetId });

const observation = (origin: AssetObservation['origin'], sourceAssetId: string, hardwareUuid: string | null = null): AssetObservation => ({
  id: sourceAssetId,
  connectorId: origin === 'connector' ? 'connector' : null,
  origin,
  source: origin === 'connector' ? 'openaev' : null,
  sourceAssetId,
  reportedName: null,
  reportedCategoryId: 'host',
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
  properties: {
    family: 'machine', hostname: null, ipAddresses: [], macAddresses: [], seenIp: null, hardwareUuid, directoryDeviceId: null,
    cloudVmId: null, cloudResourceId: null, cloudProvider: null, cloudNativeType: null, cloudRegion: null, platform: null,
    arch: null, vendor: null, model: null, operatingSystem: null, osVersion: null, isEol: null,
    agentExternalReference: null, agentExecutorType: null,
  },
});

const asset = (id: string, observations: Array<AssetObservation>, categoryId: AssetCategory = 'host'): SameAsAsset => ({ id, categoryId, observations });

describe('planSameAsGroups (opencrq #1065)', () => {
  it('groups the assets one pushed asset names, with the one it is written on', () => {
    expect(planSameAsGroups([{ pushedId: 'p1', assetId: 'c', records: [record('1', 'a'), record('2', 'b')] }]))
      .toEqual({ groups: [{ pushedId: 'p1', assetIds: ['c', 'a', 'b'], recordKeys: ['openaev::1', 'openaev::2'] }], refused: [] });
  });

  it('leaves alone a pushed asset whose records sit on one asset', () => {
    expect(planSameAsGroups([{ pushedId: 'p1', assetId: 'c', records: [record('1', 'a'), record('2', 'a')] }])).toEqual({ groups: [], refused: [] });
  });

  it('refuses a group another pushed asset was written on, though it names none of its records', () => {
    const { groups, refused } = planSameAsGroups([
      { pushedId: 'p1', assetId: 'a', records: [record('1', 'a'), record('2', 'b')] },
      { pushedId: 'p2', assetId: 'b', records: [] },
    ]);
    expect(groups).toEqual([]);
    expect(refused.map((r) => r.pushedId)).toEqual(['p1']);
  });
});

describe('sameAsRefusal (opencrq #1065)', () => {
  const group = { pushedId: 'p1', assetIds: ['a', 'b'], recordKeys: ['openaev::1', 'openaev::2'] };

  it('accepts assets holding the records named', () => {
    expect(sameAsRefusal(group, [asset('a', [observation('connector', '1'), observation('xtm_one', 'p1')]), asset('b', [observation('connector', '2')])])).toBeNull();
  });

  it('refuses when an asset is gone, or no longer holds a record named', () => {
    expect(sameAsRefusal(group, [asset('a', [observation('connector', '1')])])).toBe('changed_meanwhile');
    expect(sameAsRefusal(group, [asset('a', [observation('connector', '1')]), asset('b', [observation('connector', '3')])])).toBe('changed_meanwhile');
  });

  it('compares hardware UUIDs whatever their case, and across every observation', () => {
    const upper = asset('a', [observation('connector', '1', '4C4C4544-0051-3510-8052-B4C04F4A5931')]);
    expect(sameAsRefusal(group, [upper, asset('b', [observation('connector', '2', '4c4c4544-0051-3510-8052-b4c04f4a5931')])])).toBeNull();
    expect(sameAsRefusal(group, [upper, asset('b', [observation('connector', '2'), observation('connector', '3', '4c4c4544-0051-3510-8052-b4c04f4a5932')])]))
      .toBe('different_hardware_uuid');
  });
});
