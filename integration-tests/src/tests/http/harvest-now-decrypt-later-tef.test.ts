import { AttackOutcome_Espionage, AttackOutcome_HarvestNowDecryptLater, AttackOutcome_Ransomware, deriveSeedId } from '@app/module';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTrpcTestClient } from '../../helpers/trpc-client';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { getTestServer } from '../../setup/test-server';
import { signInAsFirstAdmin } from '../../helpers/sign-in';

interface Read { low: number, likely: number, high: number }

describe('Harvest now, decrypt later: suggested threat event frequency (HTTP/tRPC)', () => {
  const services = createTestServices(db);
  let client: ReturnType<typeof createTrpcTestClient>;
  let tenantId: string;
  let organizationId: string;
  let profile: { sectorId: string, countryIds: Array<string>, employeeCount: number, revenueBand: null };
  let japanId: string;
  let origin: { type: 'client', userId: string, tenantId: string };

  const outcomeId = (catalogId: string) => deriveSeedId(tenantId, catalogId);
  const create = async (attackOutcomeId: string, entry: Record<string, unknown> = {}) => {
    const id = uuidv7();
    const res = await client.mutation('riskScenarios.createRiskScenario', {
      id, organizationId, name: `Scenario ${id}`, description: null, attackOutcomeId, primaryAssetIds: [], ...entry,
    }, { tenantId });
    expect(res.json.error).toBeUndefined();
    return id;
  };
  const query = async (path: string, input: Record<string, unknown>) => (await client.query(path, input, { tenantId })).json.result.data;
  const catalogueReadOf = async (catalogId: string): Promise<Read> => {
    const reading: { outcomes: Array<{ attackOutcomeId: string, read: Read }> } = await query('crqIndicators.getTefCatalogReading', profile);
    return reading.outcomes.find((outcome) => outcome.attackOutcomeId === outcomeId(catalogId))!.read;
  };
  const rounded = (value: number) => Math.round(value * 1000) / 1000;

  beforeEach(async () => {
    await truncateAllTables(db);
    client = createTrpcTestClient(await getTestServer());
    const adminId = uuidv7();
    await signInAsFirstAdmin(client, { id: adminId, email: 'admin@test.com' });
    tenantId = uuidv7();
    await services.withOrigin({ type: 'platform', userId: adminId }).tenants.createTenant({ id: tenantId, name: 'Tenant' }, adminId);
    origin = { type: 'client' as const, userId: adminId, tenantId };
    const sectors = await services.withOrigin(origin).sectors.getSectors();
    const countries = await services.withOrigin(origin).countries.getCountries();
    profile = {
      sectorId: sectors.find((sector) => sector.name === 'Finance')!.id,
      countryIds: [countries.find((country) => country.isoAlpha3 === 'FRA')!.id],
      employeeCount: 700,
      revenueBand: null,
    };
    japanId = countries.find((country) => country.isoAlpha3 === 'JPN')!.id;
    organizationId = uuidv7();
    await services.withOrigin(origin).organizations.createOrganizations([{ id: organizationId, name: 'Scope' }]);
    await services.withOrigin(origin).organizations.updateOrganization(organizationId, { sectorId: profile.sectorId, countryIds: profile.countryIds, employeeCount: 700 });
  });

  it('should read the risk scope\'s Espionage frequency in automatic mode', async () => {
    const id = await create(outcomeId(AttackOutcome_HarvestNowDecryptLater));
    const espionage = await catalogueReadOf(AttackOutcome_Espionage);

    const estimate: { min: number, likely: number, max: number, read: Read & { countries: Array<string>, sector: string } } = await query('crqIndicators.getAutoTefEstimate', { riskScenarioId: id });

    expect({ low: estimate.min, likely: estimate.likely, high: estimate.max }).toEqual({ low: espionage.low, likely: espionage.likely, high: espionage.high });
    expect(estimate.read).toMatchObject({ ...espionage, countries: ['FR'] });
  });

  it('should read the Espionage frequency of a risk scope operating in two countries as their equal-weight mix', async () => {
    profile = { ...profile, countryIds: [...profile.countryIds, japanId] };
    await services.withOrigin(origin).organizations.updateOrganization(organizationId, { countryIds: profile.countryIds });
    const id = await create(outcomeId(AttackOutcome_HarvestNowDecryptLater));
    const espionage = await catalogueReadOf(AttackOutcome_Espionage);

    const estimate: { min: number, likely: number, max: number, read: Read & { countries: Array<string> } } = await query('crqIndicators.getAutoTefEstimate', { riskScenarioId: id });

    expect({ low: estimate.min, likely: estimate.likely, high: estimate.max }).toEqual({ low: espionage.low, likely: espionage.likely, high: espionage.high });
    expect(estimate.read.countries).toHaveLength(2);
  });

  it('should say which frequency is suggested and why', async () => {
    const id = await create(outcomeId(AttackOutcome_HarvestNowDecryptLater));

    expect(await query('crqIndicators.getTefSuggestion', { riskScenarioId: id })).toEqual({
      attackOutcomeId: outcomeId(AttackOutcome_Espionage),
      attackOutcomeName: 'Espionage',
      reason: 'undetected_harvest',
      available: true,
    });
  });

  it('should prefill the manual frequency with the suggestion when the access is assumed, and let it change', async () => {
    const id = await create(outcomeId(AttackOutcome_HarvestNowDecryptLater), { framing: 'access_assumed' });
    const espionage = await catalogueReadOf(AttackOutcome_Espionage);

    expect(await query('crqIndicators.getTefMode', { riskScenarioId: id })).toBe('manual');
    expect(await query('crqIndicators.getTefInput', { riskScenarioId: id })).toMatchObject({
      min: rounded(espionage.low), likely: rounded(espionage.likely), max: rounded(espionage.high),
    });

    const edit = await client.mutation('crqIndicators.upsertTefInput', { riskScenarioId: id, min: 0.1, likely: 0.2, max: 0.4 }, { tenantId });
    expect(edit.json.error).toBeUndefined();
    expect(await query('crqIndicators.getTefInput', { riskScenarioId: id })).toMatchObject({ min: 0.1, likely: 0.2, max: 0.4 });
  });

  it('should leave the frequencies of the other outcomes on their own catalogue rows, with nothing suggested', async () => {
    for (const catalogId of [AttackOutcome_Espionage, AttackOutcome_Ransomware]) {
      const id = await create(outcomeId(catalogId));
      const own = await catalogueReadOf(catalogId);

      const estimate: { min: number, likely: number, max: number } = await query('crqIndicators.getAutoTefEstimate', { riskScenarioId: id });

      expect({ low: estimate.min, likely: estimate.likely, high: estimate.max }).toEqual({ low: own.low, likely: own.likely, high: own.high });
      expect(await query('crqIndicators.getTefSuggestion', { riskScenarioId: id })).toBeNull();
    }
  });
});
