import type { EventOrigin, PushedAssetInput } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

type SeenDates = Pick<PushedAssetInput, 'firstSeenAt' | 'lastSeenAt'>;

/** When an asset XTM One pushes was first and last seen, alone and beside a connector's own sightings. */
describe('XTM One asset push: first and last seen', () => {
  const october = new Date('2026-10-01T08:00:00Z');
  const november = new Date('2026-11-01T08:00:00Z');
  const december = new Date('2026-12-01T08:00:00Z');

  let adminOrigin: EventOrigin;
  let openaevOrigin: EventOrigin;
  let openaevConnectorId: string;

  const push = async (dates: SeenDates = {}) => {
    const { items: [item] } = await services.withOrigin(adminOrigin).supportingAssets.upsertPushedAssets([{
      sourceAssetId: 'xtm-1',
      categoryId: 'host',
      name: 'srv-01',
      properties: { hostname: 'srv-01.corp.example', macAddresses: ['02:00:00:00:00:01'] },
      ...dates,
    }]);
    return item.supportingAssetId;
  };

  const reportFromOpenaev = async (dates: SeenDates) => {
    const ids = await services.withOrigin(openaevOrigin).supportingAssets.bulkUpsertAssets([{
      sourceAssetId: 'oaev-1',
      categoryId: 'host',
      connectorId: openaevConnectorId,
      source: 'openaev',
      name: 'srv-01',
      properties: { family: 'machine', hostname: 'srv-01.corp.example', macAddresses: ['02:00:00:00:00:01'] },
      ...dates,
    }]);
    return ids.get('oaev-1')!;
  };

  const seenDates = async (assetId: string) => {
    const asset = await services.withOrigin(adminOrigin).supportingAssets.getSupportingAsset(assetId);
    return { firstSeenAt: asset!.firstSeenAt, lastSeenAt: asset!.lastSeenAt };
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    const scoped = services.withOrigin(adminOrigin);
    const serviceAccountId = uuidv7();
    await scoped.serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Test OpenAEV Bot' });
    await scoped.integrationSettings.configureIntegration('openaev', serviceAccountId);
    openaevConnectorId = (await scoped.integrationSettings.getConnectorId('openaev'))!;
    openaevOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
  });

  it('should show the dates of the push, then those of the next one', async () => {
    const assetId = await push({ firstSeenAt: october, lastSeenAt: november });
    expect(await seenDates(assetId)).toEqual({ firstSeenAt: october, lastSeenAt: november });

    await push({ firstSeenAt: october, lastSeenAt: december });
    expect(await seenDates(assetId)).toEqual({ firstSeenAt: october, lastSeenAt: december });
  });

  it('should take back a date the next push corrects', async () => {
    const assetId = await push({ firstSeenAt: october, lastSeenAt: december });
    await push({ firstSeenAt: november, lastSeenAt: november });

    expect(await seenDates(assetId)).toEqual({ firstSeenAt: november, lastSeenAt: november });
  });

  it('should accept a push without dates, and clear the ones the previous push wrote', async () => {
    const assetId = await push();
    expect(await seenDates(assetId)).toEqual({ firstSeenAt: null, lastSeenAt: null });

    await push({ firstSeenAt: october, lastSeenAt: november });
    await push();

    expect(await seenDates(assetId)).toEqual({ firstSeenAt: null, lastSeenAt: null });
  });

  it('should leave a date in the future out, and keep the rest of the push', async () => {
    const assetId = await push({ firstSeenAt: october, lastSeenAt: new Date(Date.now() + 24 * 60 * 60 * 1000) });

    expect(await seenDates(assetId)).toEqual({ firstSeenAt: october, lastSeenAt: null });
  });

  it.each(['the connector', 'XTM One'])('should show the earliest and the latest sighting of both sources when %s writes last', async (last) => {
    const pushed = { firstSeenAt: october, lastSeenAt: november };
    const reported = { firstSeenAt: november, lastSeenAt: december };
    const assetId = await reportFromOpenaev(reported);
    expect(await push(pushed)).toBe(assetId);
    if (last === 'the connector') {
      await reportFromOpenaev(reported);
    }

    expect(await seenDates(assetId)).toEqual({ firstSeenAt: october, lastSeenAt: december });
  });

  it('should keep the dates a connector reported when its next report carries none', async () => {
    const assetId = await reportFromOpenaev({ firstSeenAt: october, lastSeenAt: november });
    await reportFromOpenaev({});

    expect(await seenDates(assetId)).toEqual({ firstSeenAt: october, lastSeenAt: november });
  });

  it('should show the connector\'s dates alone once XTM One withdraws the asset', async () => {
    const assetId = await reportFromOpenaev({ firstSeenAt: november, lastSeenAt: november });
    await push({ firstSeenAt: october, lastSeenAt: december });

    await services.withOrigin(adminOrigin).supportingAssets.withdrawPushedAssets(['xtm-1']);

    expect(await seenDates(assetId)).toEqual({ firstSeenAt: november, lastSeenAt: november });
  });
});
