import { describe, expect, it } from 'vitest';
import type { BatchObservation, StoredObservation } from './batch-resolution';
import type { AssetObservation, MachineConnectorProperties } from './types';
import { resolveBatchAssets } from './batch-resolution';
import { normalizeMachineProperties } from './normalization';

const report = (source: string, sourceAssetId: string, properties: Omit<MachineConnectorProperties, 'family'>, extra: Partial<AssetObservation> = {}): AssetObservation => ({
  id: sourceAssetId,
  connectorId: source === 'xtm_one' ? null : `connector-${source}`,
  origin: source === 'xtm_one' ? 'xtm_one' : 'connector',
  source,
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
  properties: { family: 'machine', ...normalizeMachineProperties({ family: 'machine', ...properties }) },
  ...extra,
});

const stored = (assetId: string, observation: AssetObservation, assetCategoryId: StoredObservation['assetCategoryId'] = 'host'): StoredObservation =>
  ({ assetId, assetCategoryId, observation });

/** The asset of each report by its own id, new assets named after the first report placed on them. */
const place = (onFile: Array<StoredObservation>, batch: Array<BatchObservation>): Record<string, string> => {
  let next = 0;
  const assetIds = resolveBatchAssets(onFile, batch, () => `fresh-${next++}`);
  const names = new Map<string, string>();
  return Object.fromEntries(batch.map(({ observation }, i) => {
    const assetId = assetIds[i];
    if (assetId.startsWith('fresh-') && !names.has(assetId)) {
      names.set(assetId, batch.filter((_, j) => assetIds[j] === assetId).map((b) => b.observation.sourceAssetId).sort()[0]);
    }
    return [observation.sourceAssetId, names.get(assetId) ?? assetId];
  }));
};

const inBothOrders = (onFile: Array<StoredObservation>, observations: Array<AssetObservation>) => {
  const batch = observations.map((observation) => ({ observation }));
  const forward = place(onFile, batch);
  expect(place(onFile, [...batch].reverse())).toEqual(forward);
  return forward;
};

describe('resolveBatchAssets', () => {
  it('joins neither of two machines pushed under the default name of a host on file, in either order', () => {
    expect(inBothOrders([stored('host', report('openaev', 'ep-1', { hostname: 'macbook-pro' }))], [
      report('xtm_one', 'm1', { hostname: 'macbook-pro', directoryDeviceId: 'id-1' }),
      report('xtm_one', 'm2', { hostname: 'macbook-pro', directoryDeviceId: 'id-2' }),
    ])).toEqual({ m1: 'm1', m2: 'm2' });
  });

  it('keeps apart a machine without identifier and the two others of its name in one batch', () => {
    expect(inBothOrders([], [
      report('xtm_one', 'm0', { hostname: 'macbook-pro' }),
      report('xtm_one', 'm1', { hostname: 'macbook-pro', directoryDeviceId: 'id-1' }),
      report('xtm_one', 'm2', { hostname: 'macbook-pro', directoryDeviceId: 'id-2' }),
    ])).toEqual({ m0: 'm0', m1: 'm1', m2: 'm2' });
  });

  it('joins neither of two connector machines to the pushed copy of their short name, in either order', () => {
    expect(inBothOrders([stored('pushed', report('xtm_one', 'x-1', { hostname: 'desk-01' }))], [
      report('openaev', 'ep-1', { hostname: 'desk-01' }),
      report('openaev', 'ep-2', { hostname: 'desk-01' }),
    ])).toEqual({ 'ep-1': 'ep-1', 'ep-2': 'ep-2' });
  });

  it('joins the one pushed copy of a host on its name', () => {
    expect(inBothOrders([stored('host', report('openaev', 'ep-1', { hostname: 'desk-01' }))], [
      report('xtm_one', 'm1', { hostname: 'desk-01', directoryDeviceId: 'id-1' }),
      report('xtm_one', 'm2', { hostname: 'desk-02' }),
    ])).toEqual({ m1: 'host', m2: 'm2' });
  });

  it('reads a placeholder serial as absent, whether it comes in or is already on file', () => {
    const onFile = report('openaev', 'ep-1', { hostname: 'desk-0058', directoryDeviceId: 'id-1' });
    const asReported: AssetObservation = {
      ...onFile,
      properties: onFile.properties?.family === 'machine' ? { ...onFile.properties, hardwareUuid: 'Defaultstring' } : undefined,
    };
    expect(inBothOrders([stored('host', asReported)], [
      report('xtm_one', 'm1', { hostname: 'desk-0099', directoryDeviceId: 'id-2', hardwareUuid: 'Defaultstring' }),
      report('xtm_one', 'm2', { hostname: 'desk-0100', directoryDeviceId: 'id-3', hardwareUuid: 'Default string' }),
    ])).toEqual({ m1: 'm1', m2: 'm2' });
  });

  it('joins on a real shared serial and on a re-enrolled machine, whatever the names', () => {
    expect(inBothOrders([stored('host', report('openaev', 'ep-1', { hostname: 'desk-01', hardwareUuid: 'HW-1', directoryDeviceId: 'id-old' }))], [
      report('xtm_one', 'm1', { hostname: 'desk-01', hardwareUuid: 'HW-1', directoryDeviceId: 'id-new' }),
      report('xtm_one', 'm2', { hostname: 'renamed', hardwareUuid: 'HW-1' }),
    ])).toEqual({ m1: 'host', m2: 'host' });
  });

  it('does not join a renamed machine through its former name, in either order', () => {
    expect(inBothOrders([stored('host', report('openaev', 'ep-1', { hostname: 'macbook-air' }))], [
      report('xtm_one', 'm1-old', { hostname: 'macbook-air', directoryDeviceId: 'id-1' }),
      report('xtm_one', 'm1', { hostname: 'anna-macbook-air', directoryDeviceId: 'id-1' }),
    ])).toEqual({ 'm1-old': 'm1', 'm1': 'm1' });
  });

  it('judges a name on what the batch rewrites, not on the report it replaces', () => {
    const before = report('openaev', 'ep-1', { hostname: 'macbook-air' });
    const after: BatchObservation = { observation: report('openaev', 'ep-1', { hostname: 'anna-macbook-air' }), storedAssetId: 'host' };
    const pushed: BatchObservation = { observation: report('xtm_one', 'm1', { hostname: 'macbook-air' }) };

    expect(place([stored('host', before)], [pushed])).toEqual({ m1: 'host' });
    expect(place([stored('host', before)], [pushed, after])).toEqual({ 'm1': 'm1', 'ep-1': 'host' });
    expect(place([stored('host', before)], [{ ...after, observation: { ...after.observation, properties: undefined } }, pushed])).toEqual({ 'm1': 'host', 'ep-1': 'host' });
  });

  it('places a report on the asset it is on file under, then on the one its reporter names', () => {
    const onFile = [stored('host', report('openaev', 'ep-1', { hostname: 'desk-01' })), stored('other', report('openaev', 'ep-2', { hostname: 'desk-02' }))];
    const pushed = report('xtm_one', 'm1', { hostname: 'desk-01' });

    expect(place(onFile, [{ observation: pushed, storedAssetId: 'other', sameAsAssetId: 'host' }])).toEqual({ m1: 'other' });
    expect(place(onFile, [{ observation: pushed, sameAsAssetId: 'other' }])).toEqual({ m1: 'other' });
  });

  it.each([['openaev', 'xtm_one'], ['xtm_one', 'openaev']])('joins a container package %s reported first to the one %s reports next, and no other package of its path', (first, second) => {
    const named = (source: string, sourceAssetId: string, reportedName: string) => report(source, sourceAssetId, {}, { reportedCategoryId: 'source_code', reportedName, properties: undefined });
    const onFile = [stored('package', named(first, 'p-1', 'Acme/app/image-a (container)'), 'source_code')];

    expect(inBothOrders(onFile, [
      named(second, 'p-2', 'acme/app/image-a (container)'),
      named(second, 'p-3', 'Acme/app/image-a (npm)'),
      named(second, 'p-4', 'Acme/app/image-a'),
    ])).toEqual({ 'p-2': 'package', 'p-3': 'p-3', 'p-4': 'p-4' });
  });

  it('never pulls a report onto an asset a person moved to another family', () => {
    const onFile = [stored('moved', report('openaev', 'ep-1', { hostname: 'desk-01', hardwareUuid: 'HW-1' }), 'web_application')];

    expect(place(onFile, [
      { observation: report('openaev', 'ep-1', { hostname: 'desk-01', hardwareUuid: 'HW-1' }), storedAssetId: 'moved' },
      { observation: report('xtm_one', 'm1', { hostname: 'desk-01', hardwareUuid: 'HW-1' }) },
    ])).toEqual({ 'ep-1': 'moved', 'm1': 'm1' });
  });
});
