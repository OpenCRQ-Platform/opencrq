import { describe, expect, it } from 'vitest';
import type { AssetCategory } from './constants';
import type { AssetObservation, MachineAssetProperties } from './types';
import type { DedupeAsset, DedupeGroup } from './dedupe-plan';
import { planAssetDedupe, selectDedupeGroups } from './dedupe-plan';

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

const machine = (source: string, hostname: string, properties: Partial<MachineAssetProperties> = {}, extra: Partial<Omit<AssetObservation, 'source'>> = {}) => observation({
  source,
  sourceAssetId: `${source}:${hostname}:${seq}`,
  reportedCategoryId: 'host',
  properties: {
    family: 'machine', hostname, ipAddresses: [], macAddresses: [], seenIp: null, hardwareUuid: null, directoryDeviceId: null,
    cloudVmId: null, cloudResourceId: null, cloudProvider: null, cloudNativeType: null, cloudRegion: null, platform: null,
    arch: null, vendor: null, model: null, operatingSystem: null, osVersion: null, isEol: null,
    agentExternalReference: null, agentExecutorType: null, ...properties,
  },
  ...extra,
});

const folds = (assets: Array<DedupeAsset>) =>
  planAssetDedupe(assets).map(({ survivorId, duplicates }) => ({ survivorId, duplicateIds: duplicates.map((d) => d.id) }));

describe('planAssetDedupe (opencrq #767)', () => {
  it('folds the pushed copy of a web application into the older OpenAEV asset', () => {
    const plan = folds([
      asset('pushed', 30, false, [observation({ source: 'xtm_one', sourceAssetId: 'xtm_one:1', origin: 'xtm_one', connectorId: null, reportedCategoryId: 'web_application', reportedName: 'kibana.acme.io', reportedUrl: 'https://kibana.acme.io' })]),
      asset('openaev', 21, true, [observation({ source: 'openaev', sourceAssetId: 'oaev-1', reportedCategoryId: 'web_application', reportedName: 'kibana.acme.io' })]),
    ]);

    expect(plan).toEqual([{ survivorId: 'openaev', duplicateIds: ['pushed'] }]);
  });

  it('keeps a connector-observed asset as survivor even when a pushed-only one is older', () => {
    const plan = folds([
      asset('pushed', 1, false, [observation({ source: 'xtm_one', sourceAssetId: 'xtm_one:2', origin: 'xtm_one', connectorId: null, reportedCategoryId: 'source_code', reportedName: 'acme/platform: ci' })]),
      asset('openaev', 21, true, [observation({ source: 'openaev', sourceAssetId: 'oaev-2', reportedCategoryId: 'source_code', reportedName: 'Acme/platform: CI' })]),
    ]);

    expect(plan).toEqual([{ survivorId: 'openaev', duplicateIds: ['pushed'] }]);
  });

  it('lists the pair of a container package already on file, and leaves the other packages of its path alone', () => {
    const named = (source: string, id: string, reportedName: string) => observation({
      source, sourceAssetId: id, reportedCategoryId: 'source_code', reportedName, ...(source === 'xtm_one' ? { origin: 'xtm_one', connectorId: null } : {}),
    });
    const plan = planAssetDedupe([
      asset('pushed', 1, false, [named('xtm_one', 'xtm_one:3', 'acme/app/image-a (container)')]),
      asset('openaev', 21, true, [named('openaev', 'oaev-3', 'Acme/app/image-a (container)')]),
      asset('npm', 2, false, [named('xtm_one', 'xtm_one:4', 'Acme/app/image-a (npm)')]),
      asset('unqualified', 3, false, [named('xtm_one', 'xtm_one:5', 'Acme/app/image-a')]),
    ]);

    expect(plan).toEqual([{ survivorId: 'openaev', duplicates: [{ id: 'pushed', joinedBy: 'applicationAddress' }], nameOnly: false }]);
  });

  it('plans nothing for assets nothing joins, and nothing on a second run', () => {
    const assets = [
      asset('a', 1, true, [observation({ source: 'openaev', sourceAssetId: 'a', reportedCategoryId: 'web_application', reportedName: 'a.acme.io' })]),
      asset('b', 2, true, [observation({ source: 'openaev', sourceAssetId: 'b', reportedCategoryId: 'web_application', reportedName: 'b.acme.io' })]),
    ];

    expect(planAssetDedupe(assets)).toEqual([]);
  });

  it('folds the pushed host copies into the OpenAEV hosts of the same hostname (opencrq #769)', () => {
    const pushed = (hostname: string) => machine('xtm_one', hostname, {}, { origin: 'xtm_one', connectorId: null });
    const host = (hostname: string, source: string) => machine(source, hostname);
    const plan = folds([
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
    const plan = folds([
      asset('c', 3, false, [name('c', 'xtm_one')]),
      asset('a', 1, true, [name('a', 'openaev')]),
      asset('b', 2, true, [name('b', 'other')]),
    ]);

    expect(plan).toEqual([{ survivorId: 'a', duplicateIds: ['b', 'c'] }]);
  });
});

describe('planAssetDedupe on machines sharing a hostname or a serial', () => {
  const connectorHost = (hostname: string, properties: Partial<MachineAssetProperties> = {}, extra: Partial<AssetObservation> = {}) =>
    machine('openaev', hostname, properties, extra);
  const pushedHost = (hostname: string, properties: Partial<MachineAssetProperties> = {}, extra: Partial<AssetObservation> = {}) =>
    machine('xtm_one', hostname, properties, { origin: 'xtm_one', connectorId: null, ...extra });

  it('joins nobody on a name two different machines carry', () => {
    expect(planAssetDedupe([
      asset('survivor', 1, true, [connectorHost('macbook-pro')]),
      asset('m1', 2, false, [pushedHost('macbook-pro', { directoryDeviceId: 'id-1' })]),
      asset('m2', 3, false, [pushedHost('macbook-pro', { directoryDeviceId: 'id-2' })]),
    ])).toEqual([]);
  });

  it('lists one machine sharing nothing but a name as a name-only group', () => {
    expect(planAssetDedupe([
      asset('survivor', 1, true, [connectorHost('macbook-pro')]),
      asset('m1', 2, false, [pushedHost('macbook-pro', { directoryDeviceId: 'id-1' })]),
    ])).toEqual([{ survivorId: 'survivor', duplicates: [{ id: 'm1', joinedBy: 'hostname' }], nameOnly: true }]);
  });

  it.each([
    ['two renamed laptops', ['laptop-1', 'laptop-2']],
    ['one renamed laptop', ['laptop-1']],
  ])('does not join %s through the name they had before', (_, ids) => {
    const laptops = [
      asset('laptop-1', 2, false, [pushedHost('anna-macbook-air', { directoryDeviceId: 'id-1' }), pushedHost('macbook-air', { directoryDeviceId: 'id-1' })]),
      asset('laptop-2', 3, false, [pushedHost('ben-macbook-air', { directoryDeviceId: 'id-2' }), pushedHost('macbook-air', { directoryDeviceId: 'id-2' })]),
    ];
    expect(planAssetDedupe([
      asset('survivor', 1, true, [connectorHost('macbook-air')]),
      ...laptops.filter((laptop) => ids.includes(laptop.id)),
    ])).toEqual([]);
  });

  it('joins a renamed machine on the name its latest observation reports, never on an earlier one', () => {
    const renamed = asset('renamed', 1, true, [
      connectorHost('old-name', { directoryDeviceId: 'id-1' }, { lastSeenAt: new Date('2026-11-01') }),
      connectorHost('new-name', { directoryDeviceId: 'id-1' }, { lastSeenAt: new Date('2026-12-01') }),
    ]);
    const copy = (hostname: string) => asset('copy', 2, false, [pushedHost(hostname)]);

    expect(folds([renamed, copy('new-name')])).toEqual([{ survivorId: 'renamed', duplicateIds: ['copy'] }]);
    expect(folds([renamed, copy('old-name')])).toEqual([]);
  });

  it('keeps a machine re-enrolled under a new directory id as one, its own name never ambiguous', () => {
    expect(planAssetDedupe([
      asset('host', 1, true, [connectorHost('desk-01', { hardwareUuid: 'HW-1', directoryDeviceId: 'id-old' })]),
      asset('re-enrolled', 2, false, [pushedHost('desk-01', { hardwareUuid: 'HW-1', directoryDeviceId: 'id-new' })]),
      asset('serial-only', 3, false, [pushedHost('desk-01', { hardwareUuid: 'HW-1' })]),
      asset('nameless', 4, false, [pushedHost('desk-01')]),
    ])).toEqual([
      { survivorId: 'host', duplicates: [{ id: 're-enrolled', joinedBy: 'hardwareUuid' }, { id: 'serial-only', joinedBy: 'hardwareUuid' }], nameOnly: false },
      { survivorId: 'host', duplicates: [{ id: 'nameless', joinedBy: 'hostname' }], nameOnly: true },
    ]);
  });

  it.each([
    ['Defaultstring', 'Defaultstring'],
    ['Default string', 'DEFAULT-STRING'],
    ['To be filled by O.E.M.', 'To Be Filled By O.E.M.'],
    ['00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'],
  ])('reads the stored placeholder serials %s and %s as absent', (mine, theirs) => {
    expect(planAssetDedupe([
      asset('a', 1, true, [connectorHost('desk-0058', { hardwareUuid: mine, directoryDeviceId: 'id-1' })]),
      asset('b', 2, false, [pushedHost('desk-0099', { hardwareUuid: theirs, directoryDeviceId: 'id-2' })]),
    ])).toEqual([]);
    // Nor do two spellings of a placeholder tell one machine from another.
    expect(folds([
      asset('a', 1, true, [connectorHost('desk-0058', { hardwareUuid: mine })]),
      asset('b', 2, false, [pushedHost('desk-0058', { hardwareUuid: theirs })]),
    ])).toEqual([{ survivorId: 'a', duplicateIds: ['b'] }]);
  });

  it('still joins two names on a real shared serial', () => {
    expect(planAssetDedupe([
      asset('a', 1, true, [connectorHost('desk-0058', { hardwareUuid: 'C02XK0AAJG5H' })]),
      asset('b', 2, false, [pushedHost('desk-0099', { hardwareUuid: 'C02XK0AAJG5H' })]),
    ])).toEqual([{ survivorId: 'a', duplicates: [{ id: 'b', joinedBy: 'hardwareUuid' }], nameOnly: false }]);
  });

  it('compares whole groups: a member the survivor does not contradict can still refuse the join', () => {
    expect(planAssetDedupe([
      asset('host', 1, true, [connectorHost('desk-01', { hardwareUuid: 'HW-1' })]),
      asset('enrolled', 2, false, [pushedHost('desk-01', { hardwareUuid: 'HW-1', directoryDeviceId: 'id-1' })]),
      asset('other', 3, false, [pushedHost('desk-01', { directoryDeviceId: 'id-2' })]),
    ])).toEqual([{ survivorId: 'host', duplicates: [{ id: 'enrolled', joinedBy: 'hardwareUuid' }], nameOnly: false }]);
  });

  it('does not let a machine reported under a short name and an FQDN bridge two others', () => {
    expect(planAssetDedupe([
      asset('bridge', 1, true, [connectorHost('desk-01'), connectorHost('desk-01.corp.local')]),
      asset('a', 2, false, [pushedHost('desk-01', { directoryDeviceId: 'id-1' })]),
      asset('b', 3, false, [pushedHost('desk-01.corp.local', { directoryDeviceId: 'id-2' })]),
    ])).toEqual([]);
  });
});

describe('selectDedupeGroups', () => {
  const proven: DedupeGroup = { survivorId: 'a', duplicates: [{ id: 'b', joinedBy: 'hardwareUuid' }], nameOnly: false };
  const named: DedupeGroup = { survivorId: 'c', duplicates: [{ id: 'd', joinedBy: 'hostname' }], nameOnly: true };

  it('merges only what an identifier proves by default', () => {
    expect(selectDedupeGroups([proven, named], undefined)).toEqual([proven]);
  });

  it('merges exactly the groups named', () => {
    expect(selectDedupeGroups([proven, named], ['c'])).toEqual([named]);
    expect(selectDedupeGroups([proven, named], [])).toEqual([]);
  });
});
