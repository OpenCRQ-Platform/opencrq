import type { EventOrigin } from '@app/module';
import { declaredEstate, declaredEstateEvents, financialProfileEvents, organizationAssetMappingEvents, organizationIdentityEvents, serviceAccounts } from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenant, createTenantUser, createTenantWithAdmin } from '../../helpers/factories';
import { EMPTY_ANSWERS } from '../../helpers/financial-profile-answers';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

describe('Risk scope change journals', () => {
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let tenantId: string;
  let organizationId: string;

  const createAsset = async (name: string, mapIntoOrganizationId: string | null = null) => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
      id, name, description: null, ownerId: null, exposure: 'unknown', categoryId: 'host', mapIntoOrganizationId,
    });
    return id;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    tenantId = setup.tenantId;
    organizationId = uuidv7();
    await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id: organizationId, name: 'Scope' }]);
  });

  describe('financial profile', () => {
    const save = async (answers: Partial<typeof EMPTY_ANSWERS>) =>
      services.withOrigin(adminOrigin).financialProfiles.saveFinancialProfile(organizationId, { ...EMPTY_ANSWERS, ...answers });
    const history = async () => services.withOrigin(adminOrigin).financialProfiles.getFinancialProfileHistory(organizationId);

    it('should journal each answer a save changes, typed, with its author', async () => {
      await save({ annualRevenue: 50_000_000, operatingDaysBand: 'about_250', recordsHeldGate: true });
      await save({ annualRevenue: 80_000_000, operatingDaysBand: 'about_250', recordsHeldGate: false });

      const events = await history();
      expect(events.map((event) => [event.field, event.before, event.after]).toSorted()).toEqual([
        ['annualRevenue', 50_000_000, 80_000_000],
        ['annualRevenue', null, 50_000_000],
        ['operatingDaysBand', null, 'about_250'],
        ['recordsHeldGate', null, true],
        ['recordsHeldGate', true, false],
      ].toSorted());
      expect(events.every((event) => event.userName !== null)).toBe(true);
      const rows = await db.select().from(financialProfileEvents).where(eq(financialProfileEvents.organizationId, organizationId));
      expect(rows.every((row) => row.userId === adminUserId)).toBe(true);
    });

    it('should journal nothing for a save repeating the stored answers', async () => {
      await save({ grossMarginPct: 40 });
      await save({ grossMarginPct: 40 });

      expect(await history()).toHaveLength(1);
    });

    it('should journal the detail a closed gate clears', async () => {
      await save({ recordsHeldGate: true, individualsBand: '100k_500k' });
      await save({ recordsHeldGate: false, individualsBand: '100k_500k' });

      const latest = (await history()).filter((event) => event.before !== null);
      expect(latest.map((event) => [event.field, event.after]).toSorted()).toEqual([['individualsBand', null], ['recordsHeldGate', false]]);
    });

    it('should leave the identity journal untouched when the revenue rewrites the revenue band', async () => {
      await save({ annualRevenue: 50_000_000 });

      expect(await services.withOrigin(adminOrigin).organizations.getIdentityHistory(organizationId)).toEqual([]);
    });
  });

  describe('identity', () => {
    const history = async () => services.withOrigin(adminOrigin).organizations.getIdentityHistory(organizationId);

    it('should journal each identity field a save changes', async () => {
      const [sector] = await services.withOrigin(adminOrigin).sectors.getSectors();
      await services.withOrigin(adminOrigin).organizations.updateOrganization(organizationId, {
        name: 'Renamed', sectorId: sector.id, employeeCount: 120, description: null,
      });

      const events = await history();
      expect(events.map((event) => [event.field, event.before, event.after]).toSorted()).toEqual([
        ['employeeCount', null, 120],
        ['name', 'Scope', 'Renamed'],
        ['sectorId', null, sector.id],
      ]);
      const rows = await db.select().from(organizationIdentityEvents).where(eq(organizationIdentityEvents.organizationId, organizationId));
      expect(rows.every((row) => row.userId === adminUserId)).toBe(true);
    });

    it('should journal the three reaction times as one field', async () => {
      const scoped = services.withOrigin(adminOrigin).organizations;
      await scoped.updateOrganization(organizationId, { reactionTimeMin: 1, reactionTimeLikely: 4, reactionTimeMax: 12 });
      await scoped.updateOrganization(organizationId, { reactionTimeMin: 1, reactionTimeLikely: 6, reactionTimeMax: 12 });
      await scoped.updateOrganization(organizationId, { reactionTimeMin: null, reactionTimeLikely: null, reactionTimeMax: null });

      const events = (await history()).toSorted((a, b) => a.id.localeCompare(b.id));
      expect(events.map((event) => [event.field, event.before, event.after])).toEqual([
        ['reactionTime', null, [1, 4, 12]],
        ['reactionTime', [1, 4, 12], [1, 6, 12]],
        ['reactionTime', [1, 6, 12], null],
      ]);
    });

    it('should journal nothing for a save repeating the stored identity', async () => {
      await services.withOrigin(adminOrigin).organizations.updateOrganization(organizationId, { name: 'Scope', employeeCount: null });

      expect(await history()).toEqual([]);
    });

    it('should not show a scope journal to another tenant', async () => {
      const asset = await createAsset('a');
      await services.withOrigin(adminOrigin).organizations.updateOrganization(organizationId, { name: 'Renamed', mapping: { added: [asset], removed: [] } });
      await services.withOrigin(adminOrigin).financialProfiles.saveFinancialProfile(organizationId, { ...EMPTY_ANSWERS, grossMarginPct: 40 });
      const [mappingEvent] = await services.withOrigin(adminOrigin).organizations.getAssetMappingHistory(organizationId);
      expect(await services.withOrigin(adminOrigin).organizations.getAssetMappingEventAssets(mappingEvent.id)).toHaveLength(1);
      const otherTenantId = await createTenant(services, adminUserId);
      const other = services.withOrigin({ type: 'client', tenantId: otherTenantId, userId: adminUserId });

      expect(await other.organizations.getIdentityHistory(organizationId)).toEqual([]);
      expect(await other.organizations.getAssetMappingHistory(organizationId)).toEqual([]);
      expect(await other.organizations.getAssetMappingEventAssets(mappingEvent.id)).toEqual([]);
      expect(await other.financialProfiles.getFinancialProfileHistory(organizationId)).toEqual([]);
    });
  });

  describe('asset mapping', () => {
    const history = async () => services.withOrigin(adminOrigin).organizations.getAssetMappingHistory(organizationId);
    const assetsOf = async (eventId: string) => (await services.withOrigin(adminOrigin).organizations.getAssetMappingEventAssets(eventId))
      .map((asset) => [asset.change, asset.name]).toSorted();

    it('should journal one event per save, with the assets it really added and removed', async () => {
      const [first, second, third] = [await createAsset('a'), await createAsset('b'), await createAsset('c')];
      const scoped = services.withOrigin(adminOrigin).organizations;
      await scoped.updateOrganization(organizationId, { estateMode: 'closed', mapping: { added: [first, second], removed: [] } });
      await scoped.updateOrganization(organizationId, { mapping: { added: [first, third], removed: [second] } });

      const [latest, earliest] = await history();
      expect(earliest).toMatchObject({ addedCount: 2, removedCount: 0, estateMode: { from: 'open', to: 'closed' } });
      expect(latest).toMatchObject({ addedCount: 1, removedCount: 1, estateMode: null });
      expect(await assetsOf(latest.id)).toEqual([['added', 'c'], ['removed', 'b']]);
    });

    it('should journal nothing for a save that maps nothing new and keeps the estate mode', async () => {
      const asset = await createAsset('a');
      const scoped = services.withOrigin(adminOrigin).organizations;
      await scoped.updateOrganization(organizationId, { mapping: { added: [asset], removed: [] } });
      await scoped.updateOrganization(organizationId, { estateMode: 'open', mapping: { added: [asset], removed: [uuidv7()] } });

      expect(await history()).toHaveLength(1);
    });

    it('should leave alone, and journal nothing for, an asset a save both adds and removes', async () => {
      const [mapped, unmapped, kept] = [await createAsset('mapped'), await createAsset('unmapped'), await createAsset('kept')];
      const scoped = services.withOrigin(adminOrigin).organizations;
      await scoped.updateOrganization(organizationId, { mapping: { added: [mapped], removed: [] } });
      await scoped.updateOrganization(organizationId, { mapping: { added: [kept, mapped, unmapped], removed: [mapped, unmapped] } });

      const [latest] = await history();
      expect(latest).toMatchObject({ addedCount: 1, removedCount: 0 });
      expect(await assetsOf(latest.id)).toEqual([['added', 'kept']]);
      expect(await scoped.getOrganization(organizationId)).toMatchObject({ mappedAssetCount: 2 });
    });

    it('should journal the assets a scope is created with and an asset created inside it', async () => {
      const asset = await createAsset('a');
      const created = uuidv7();
      await services.withOrigin(adminOrigin).organizations.createOrganizations([
        { id: created, name: 'Closed', estateMode: 'closed', mappedAssetIds: [asset] },
      ]);
      await createAsset('inside', created);

      const events = await services.withOrigin(adminOrigin).organizations.getAssetMappingHistory(created);
      expect(events.map((event) => [event.addedCount, event.removedCount])).toEqual([[1, 0], [1, 0]]);
    });

    it('should keep the counts of an event whose asset was deleted since', async () => {
      const asset = await createAsset('a');
      await services.withOrigin(adminOrigin).organizations.updateOrganization(organizationId, { mapping: { added: [asset], removed: [] } });
      await services.withOrigin(adminOrigin).supportingAssets.deleteSupportingAssets([asset]);

      const [event] = await history();
      expect(event.addedCount).toBe(1);
      expect(await assetsOf(event.id)).toEqual([]);
    });

    it('should go with its risk scope', async () => {
      await services.withOrigin(adminOrigin).organizations.updateOrganization(organizationId, { mapping: { added: [await createAsset('a')], removed: [] } });
      await services.withOrigin(adminOrigin).organizations.deleteOrganizations([organizationId]);

      expect(await db.select().from(organizationAssetMappingEvents).where(eq(organizationAssetMappingEvents.organizationId, organizationId))).toEqual([]);
    });
  });

  describe('a change made with a service account', () => {
    let serviceAccountId: string;
    let connectorOrigin: EventOrigin;

    beforeEach(async () => {
      serviceAccountId = uuidv7();
      await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'Sync Bot' });
      connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    });

    const bySa = () => services.withOrigin(connectorOrigin);
    const asAdmin = () => services.withOrigin(adminOrigin);

    const makeChanges = async (scoped: ReturnType<typeof bySa>) => {
      await scoped.financialProfiles.saveFinancialProfile(organizationId, { ...EMPTY_ANSWERS, grossMarginPct: 40 });
      await scoped.organizations.updateOrganization(organizationId, { name: 'Renamed', mapping: { added: [await createAsset('a')], removed: [] } });
      await scoped.declaredEstate.saveDeclaredEstate(organizationId, [{ kind: 'servers', bounds: { low: 11, high: 50 }, internetFacing: null }]);
    };

    const actorsOf = async () => ({
      financial: (await asAdmin().financialProfiles.getFinancialProfileHistory(organizationId)),
      identity: (await asAdmin().organizations.getIdentityHistory(organizationId)),
      mapping: (await asAdmin().organizations.getAssetMappingHistory(organizationId)),
      estate: (await asAdmin().declaredEstate.getDeclaredEstateHistory(organizationId)),
    });

    it('should be stored with the service account as actor and read back with its name', async () => {
      await makeChanges(bySa());

      const { financial, identity, mapping, estate } = await actorsOf();
      for (const events of [financial, identity, mapping, estate]) {
        expect(events.length).toBeGreaterThan(0);
        expect(events.every((event) => event.userName === null && event.serviceAccountId === serviceAccountId && event.serviceAccountName === 'Sync Bot')).toBe(true);
      }
      const stored = [
        ...await db.select().from(financialProfileEvents),
        ...await db.select().from(organizationIdentityEvents),
        ...await db.select().from(organizationAssetMappingEvents),
        ...await db.select().from(declaredEstateEvents),
      ];
      expect(stored.every((row) => row.userId === null && row.serviceAccountId === serviceAccountId)).toBe(true);
    });

    it('should leave a change made by a user without a service account', async () => {
      await makeChanges(asAdmin());

      const { financial, identity, mapping, estate } = await actorsOf();
      for (const events of [financial, identity, mapping, estate]) {
        expect(events.length).toBeGreaterThan(0);
        expect(events.every((event) => event.userName !== null && event.serviceAccountId === null && event.serviceAccountName === null)).toBe(true);
      }
    });

    it('should keep its events with no actor once the service account is deleted', async () => {
      await makeChanges(bySa());
      await db.delete(serviceAccounts).where(eq(serviceAccounts.id, serviceAccountId));

      const { financial, identity, mapping, estate } = await actorsOf();
      for (const events of [financial, identity, mapping, estate]) {
        expect(events.length).toBeGreaterThan(0);
        expect(events.every((event) => event.userName === null && event.serviceAccountId === null && event.serviceAccountName === null)).toBe(true);
      }
    });

    it('should name the service account that set a declared answer until a user sets it again', async () => {
      const answers = (low: number) => [{ kind: 'servers' as const, bounds: { low, high: 50 }, internetFacing: null }];
      const read = async () => (await asAdmin().declaredEstate.getDeclaredEstate(organizationId)).find((row) => row.kind === 'servers');

      await bySa().declaredEstate.saveDeclaredEstate(organizationId, answers(11));
      expect(await read()).toMatchObject({ setByName: null, setByServiceAccountId: serviceAccountId, setByServiceAccountName: 'Sync Bot' });

      await asAdmin().declaredEstate.saveDeclaredEstate(organizationId, answers(12));
      expect(await read()).toMatchObject({ setByServiceAccountId: null, setByServiceAccountName: null });
      expect((await read())?.setByName).not.toBeNull();

      await bySa().declaredEstate.saveDeclaredEstate(organizationId, answers(13));
      expect(await read()).toMatchObject({ setByName: null, setByServiceAccountId: serviceAccountId });

      await db.delete(serviceAccounts).where(eq(serviceAccounts.id, serviceAccountId));
      expect(await read()).toMatchObject({ setByName: null, setByServiceAccountId: null, setByServiceAccountName: null });
    });

    it('should be refused when an event carries both a user and a service account', async () => {
      const both = { id: uuidv7(), tenantId, organizationId, userId: adminUserId, serviceAccountId };
      const refusedBy = async (statement: PromiseLike<unknown>) => statement.then(() => undefined, (error: unknown) => error);

      expect(await refusedBy(db.insert(financialProfileEvents).values({ ...both, field: 'grossMarginPct' })))
        .toMatchObject({ cause: { constraint: 'financial_profile_events_one_actor_ck' } });
      expect(await refusedBy(db.insert(organizationIdentityEvents).values({ ...both, field: 'name' })))
        .toMatchObject({ cause: { constraint: 'organization_identity_events_one_actor_ck' } });
      expect(await refusedBy(db.insert(organizationAssetMappingEvents).values({ ...both, addedCount: 1, removedCount: 0 })))
        .toMatchObject({ cause: { constraint: 'organization_asset_mapping_events_one_actor_ck' } });
      expect(await refusedBy(db.insert(declaredEstateEvents).values({ ...both, kind: 'servers' })))
        .toMatchObject({ cause: { constraint: 'declared_estate_events_one_actor_ck' } });
      expect(await refusedBy(db.insert(declaredEstate).values({
        tenantId, organizationId, kind: 'servers', low: 1, high: 2, setByUserId: adminUserId, setByServiceAccountId: serviceAccountId,
      }))).toMatchObject({ cause: { constraint: 'declared_estate_one_setter_ck' } });
    });

    it('should hide the name of the service account from a member who cannot manage security, and keep its id', async () => {
      await makeChanges(bySa());
      const member = services.withOrigin((await createTenantUser(services, db, adminOrigin)).origin);

      const [financialEvent] = await member.financialProfiles.getFinancialProfileHistory(organizationId);
      expect(financialEvent).toMatchObject({ userName: null, serviceAccountId, serviceAccountName: null });
      const [estateEvent] = await member.declaredEstate.getDeclaredEstateHistory(organizationId);
      expect(estateEvent).toMatchObject({ serviceAccountId, serviceAccountName: null });
      const servers = (await member.declaredEstate.getDeclaredEstate(organizationId)).find((row) => row.kind === 'servers');
      expect(servers).toMatchObject({ setByName: null, setByServiceAccountId: serviceAccountId, setByServiceAccountName: null });

      const [adminEvent] = await asAdmin().financialProfiles.getFinancialProfileHistory(organizationId);
      expect(adminEvent).toMatchObject({ serviceAccountId, serviceAccountName: 'Sync Bot' });
      const adminServers = (await asAdmin().declaredEstate.getDeclaredEstate(organizationId)).find((row) => row.kind === 'servers');
      expect(adminServers).toMatchObject({ setByServiceAccountId: serviceAccountId, setByServiceAccountName: 'Sync Bot' });
    });
  });
});
