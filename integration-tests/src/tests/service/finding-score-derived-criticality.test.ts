import type { EventOrigin, SecurityNeedLevel, SupportToPrimaryLinkRole } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { findingScoreFixtures } from '../../helpers/finding-score-fixtures';
import { recomputePrimaryAssetReach } from '../../helpers/primary-asset-reach';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

describe('finding score with the derived criticality', () => {
  let adminOrigin: EventOrigin;
  let adminTenantId: string;
  let adminUserId: string;
  let organizationId: string;

  const { attachCve, breakdownOf, createAsset, insertCve } = findingScoreFixtures(services, db, () => ({ origin: adminOrigin, tenantId: adminTenantId, userId: adminUserId }));

  const as = () => services.withOrigin(adminOrigin);

  const serve = async (supportingAssetId: string, name: string, needs: { confidentiality?: SecurityNeedLevel, availability?: SecurityNeedLevel }, roles: Array<SupportToPrimaryLinkRole>) => {
    const primaryAssetId = uuidv7();
    await as().primaryAssets.createPrimaryAsset({
      id: primaryAssetId, organizationId, name, description: null, ownerId: null, businessValueCategoryIds: [], ...needs,
    });
    await as().assetDependencies.createSupportToPrimaryLinks([{ id: uuidv7(), supportingAssetId, primaryAssetId, roles }]);
    await recomputePrimaryAssetReach(services, adminTenantId);
    return primaryAssetId;
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminTenantId = setup.tenantId;
    adminUserId = setup.userId;
    organizationId = uuidv7();
    await as().organizations.createOrganizations([{ id: organizationId, name: 'Org' }]);
  });

  it('should score a finding on an asset declared low with the very high confidentiality a process passes it, its details naming the process and the role', async () => {
    const assetId = await createAsset('Payroll server', { exposure: 'internet_facing', criticality: 'low' });
    const payroll = await serve(assetId, 'Payroll', { confidentiality: 'very_high' }, ['stores']);
    const evidenceId = await attachCve(assetId, await insertCve('CVE-2026-1001'));

    const breakdown = await breakdownOf(evidenceId);

    expect(breakdown.factors.potentialImpact.terms.criticalityCountedAs).toBe('very_high');
    expect(breakdown.columns.potentialImpact.criticality).toBe('very_high');
    expect(await as().supportingAssets.getCriticalityDetails(assetId)).toMatchObject({
      retained: { criticality: 'very_high', origin: 'business_context' },
      declared: { criticality: 'low', origin: { kind: 'manual' } },
      businessContext: {
        criterion: 'confidentiality',
        criteria: [{ criterion: 'confidentiality', level: 'very_high', origins: [{ primaryAssetId: payroll, primaryAssetName: 'Payroll', roles: ['stores'] }] }],
      },
      technicalRelations: null,
    });
  });

  it('should keep a declared criticality above every derived level, its details naming it as saved by hand', async () => {
    const assetId = await createAsset('Core router', { exposure: 'internet_facing', criticality: 'very_high' });
    await serve(assetId, 'Billing', { confidentiality: 'high' }, ['stores']);
    const evidenceId = await attachCve(assetId, await insertCve('CVE-2026-1002'));

    const breakdown = await breakdownOf(evidenceId);

    expect(breakdown.factors.potentialImpact.terms.criticalityCountedAs).toBe('very_high');
    expect(breakdown.columns.potentialImpact.criticality).toBe('very_high');
    expect(await as().supportingAssets.getCriticalityDetails(assetId)).toMatchObject({
      retained: { criticality: 'very_high', origin: 'declared' },
      declared: { criticality: 'very_high', origin: { kind: 'manual' } },
    });
  });

  it('should score an asset whose links pass only not applicable or nothing as one without links', async () => {
    const flaw = await insertCve('CVE-2026-1003');
    const linked = await createAsset('Linked host', { exposure: 'internet_facing', criticality: 'medium' });
    const unlinked = await createAsset('Unlinked host', { exposure: 'internet_facing', criticality: 'medium' });
    await serve(linked, 'Notes', { confidentiality: 'not_applicable', availability: 'very_high' }, ['monitors']);
    const linkedEvidence = await attachCve(linked, flaw);
    const unlinkedEvidence = await attachCve(unlinked, flaw);

    const [onLinked, onUnlinked] = [await breakdownOf(linkedEvidence), await breakdownOf(unlinkedEvidence)];

    expect(onLinked.score).toBe(onUnlinked.score);
    expect(onLinked.columns.potentialImpact.criticality).toBe('medium');
  });

  it('should score a declared unknown with the derived level, and without one follow the tenant setting', async () => {
    await as().crqIndicatorSettings.updateCrqIndicatorSettings({ unknownCriticalityCountsAs: 'very_high' });
    const flaw = await insertCve('CVE-2026-1004');
    const derived = await createAsset('Derived host', { exposure: 'internet_facing' });
    const unset = await createAsset('Unset host', { exposure: 'internet_facing' });
    await serve(derived, 'Billing', { availability: 'high' }, ['supports_availability']);

    const onDerived = await breakdownOf(await attachCve(derived, flaw));
    const onUnset = await breakdownOf(await attachCve(unset, flaw));

    expect(onDerived.factors.potentialImpact.terms.criticalityCountedAs).toBe('high');
    expect(onDerived.columns.potentialImpact.criticality).toBe('high');
    expect(await as().supportingAssets.getCriticalityDetails(derived)).toMatchObject({
      retained: { criticality: 'high', origin: 'business_context' },
      declared: { criticality: 'unknown', origin: { kind: 'unknown' } },
    });
    expect(onUnset.factors.potentialImpact.terms.criticalityCountedAs).toBe('very_high');
    expect(onUnset.columns.potentialImpact.criticality).toBe('unknown');
  });

  it('should rescore a finding once a lowered need reaches the reach rows', async () => {
    const assetId = await createAsset('App', { exposure: 'internet_facing', criticality: 'low' });
    const process = await serve(assetId, 'Payroll', { confidentiality: 'very_high' }, ['stores']);
    const evidenceId = await attachCve(assetId, await insertCve('CVE-2026-1005'));
    const before = await breakdownOf(evidenceId);

    await as().primaryAssets.updatePrimaryAsset(process, { confidentiality: 'medium' });
    await recomputePrimaryAssetReach(services, adminTenantId);
    const after = await breakdownOf(evidenceId);

    expect(after.factors.potentialImpact.terms.criticalityCountedAs).toBe('medium');
    expect(after.score).toBeLessThan(before.score);
  });
});
