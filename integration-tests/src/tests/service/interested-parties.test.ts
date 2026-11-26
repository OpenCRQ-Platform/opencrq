import type { EventOrigin, InterestedPartyKind } from '@app/module';
import {
  BusinessValueCategory_ServicesUnderCommitments,
  deriveSeedId,
  interestedParties,
  LossDriver_ContractualPenalties,
  requirementInterestedParties,
} from '@app/module';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenant, createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

describe('Interested parties', () => {
  let adminOrigin: EventOrigin;
  let adminUserId: string;
  let tenantId: string;
  let organizationId: string;

  const seeded = (catalogId: string) => deriveSeedId(tenantId, catalogId);

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    adminUserId = setup.userId;
    tenantId = setup.tenantId;
    organizationId = uuidv7();
    await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id: organizationId, name: 'Scope' }]);
  });

  const createScope = async (name: string) => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).organizations.createOrganizations([{ id, name }]);
    return id;
  };

  const createParty = async (name: string, scopeId = organizationId, kind: InterestedPartyKind = 'customer') => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).interestedParties.createInterestedParty({ id, organizationId: scopeId, name, description: null, kind });
    return id;
  };

  const createRequirement = async (interestedPartyIds: Array<string>, scopeId = organizationId) => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).requirements.createRequirement({
      id,
      organizationId: scopeId,
      name: `Requirement ${id.substring(0, 8)}`,
      description: null,
      interestedPartyIds,
      protectsConfidentiality: false,
      protectsIntegrity: false,
      protectsAvailability: true,
      primaryAssetIds: [],
      businessValueCategoryIds: [seeded(BusinessValueCategory_ServicesUnderCommitments)],
      lossDriverIds: [seeded(LossDriver_ContractualPenalties)],
    });
    return id;
  };

  describe('CRUD', () => {
    it('should create a party, list it with its requirement count and edit it', async () => {
      const id = await createParty('Key customers', organizationId, 'customer');
      await createRequirement([id]);
      await createRequirement([id]);

      const listed = await services.withOrigin(adminOrigin).interestedParties.getInterestedParties(organizationId);
      expect(listed).toMatchObject([{ id, name: 'Key customers', kind: 'customer', description: null, requirementCount: 2 }]);

      await services.withOrigin(adminOrigin).interestedParties.updateInterestedParty(id, { name: 'Strategic customers', kind: 'partner', description: 'Top ten' });
      const [edited] = await services.withOrigin(adminOrigin).interestedParties.getInterestedParties(organizationId);
      expect(edited).toMatchObject({ name: 'Strategic customers', kind: 'partner', description: 'Top ten', requirementCount: 2 });
    });

    it('should list a party no requirement is owed to with a count of zero, sorted by name', async () => {
      await createParty('Zeta');
      await createParty('école');
      await createParty('Alpha');

      const listed = await services.withOrigin(adminOrigin).interestedParties.getInterestedParties(organizationId);
      expect(listed.map((party) => [party.name, party.requirementCount])).toEqual([['Alpha', 0], ['école', 0], ['Zeta', 0]]);
    });

    it('should refuse a kind outside the list', async () => {
      await expect(db.insert(interestedParties).values({
        id: uuidv7(), tenantId, organizationId, name: 'Odd', kind: 'martian' as InterestedPartyKind,
      })).rejects.toMatchObject({ cause: { constraint: 'interested_parties_kind_ck' } });
    });

    it('should refuse an unknown risk scope', async () => {
      await expect(createParty('Orphan', uuidv7())).rejects.toThrow('Access Denied');
    });
  });

  describe('unique name', () => {
    it('should refuse a name taken in the risk scope, ignoring case and accents', async () => {
      await createParty('Régulateur');

      await expect(createParty('REGULATEUR')).rejects.toMatchObject({ name: 'InterestedPartyNameTakenError' });
    });

    it('should refuse a rename onto another party name', async () => {
      await createParty('Customers');
      const second = await createParty('Suppliers');

      await expect(services.withOrigin(adminOrigin).interestedParties.updateInterestedParty(second, { name: 'customers' }))
        .rejects.toMatchObject({ name: 'InterestedPartyNameTakenError' });
    });

    it('should allow the same name in two risk scopes', async () => {
      const otherScopeId = await createScope('Other scope');
      await createParty('Customers');

      await expect(createParty('Customers', otherScopeId)).resolves.toBeTruthy();
    });
  });

  describe('requirements', () => {
    it('should link a requirement to several parties and edit them as a difference', async () => {
      const customers = await createParty('Customers');
      const regulator = await createParty('Regulator', organizationId, 'regulator');
      const insurer = await createParty('Insurer', organizationId, 'insurer');
      const id = await createRequirement([customers, regulator]);

      const stored = await services.withOrigin(adminOrigin).requirements.getRequirement(id);
      expect(stored!.interestedParties.map((party) => party.name)).toEqual(['Customers', 'Regulator']);

      await services.withOrigin(adminOrigin).requirements.updateRequirement(id, { interestedPartyIds: [regulator, insurer] });

      const edited = await services.withOrigin(adminOrigin).requirements.getRequirement(id);
      expect(edited!.interestedParties.map((party) => party.name)).toEqual(['Insurer', 'Regulator']);
      expect((await services.withOrigin(adminOrigin).interestedParties.getInterestedParties(organizationId))
        .map((party) => [party.name, party.requirementCount])).toEqual([['Customers', 0], ['Insurer', 1], ['Regulator', 1]]);
    });

    it('should refuse a requirement with no interested party, at creation and at edit', async () => {
      const customers = await createParty('Customers');
      const id = await createRequirement([customers]);

      await expect(createRequirement([])).rejects.toMatchObject({ name: 'RequirementWithoutInterestedPartyError' });
      await expect(services.withOrigin(adminOrigin).requirements.updateRequirement(id, { interestedPartyIds: [] }))
        .rejects.toMatchObject({ name: 'RequirementWithoutInterestedPartyError' });
      expect((await services.withOrigin(adminOrigin).requirements.getRequirement(id))!.interestedParties).toHaveLength(1);
    });

    it('should refuse a party of another risk scope', async () => {
      const otherScopeId = await createScope('Other scope');
      const foreign = await createParty('Elsewhere', otherScopeId);
      const own = await createParty('Customers');
      const id = await createRequirement([own]);

      await expect(createRequirement([foreign])).rejects.toThrow('Access Denied');
      await expect(services.withOrigin(adminOrigin).requirements.updateRequirement(id, { interestedPartyIds: [own, foreign] }))
        .rejects.toThrow('Access Denied');
    });

    it('should show the parties of a broken requirement', async () => {
      const customers = await createParty('Customers');
      const regulator = await createParty('Regulator', organizationId, 'regulator');
      const id = await createRequirement([customers, regulator]);

      const listed = await services.withOrigin(adminOrigin).requirements.getRequirements(organizationId);
      expect(listed.find((row) => row.id === id)!.interestedParties.map((party) => party.kind)).toEqual(['customer', 'regulator']);
    });
  });

  describe('delete', () => {
    it('should delete a party that is not the only one of a requirement and unlink it', async () => {
      const customers = await createParty('Customers');
      const regulator = await createParty('Regulator');
      const id = await createRequirement([customers, regulator]);

      await services.withOrigin(adminOrigin).interestedParties.deleteInterestedParties([regulator]);

      expect((await services.withOrigin(adminOrigin).requirements.getRequirement(id))!.interestedParties.map((party) => party.id)).toEqual([customers]);
      expect(await db.select().from(requirementInterestedParties).where(eq(requirementInterestedParties.interestedPartyId, regulator))).toEqual([]);
    });

    it('should refuse to delete the only party of a requirement, and delete nothing', async () => {
      const customers = await createParty('Customers');
      const unused = await createParty('Unused');
      const id = await createRequirement([customers]);

      await expect(services.withOrigin(adminOrigin).interestedParties.deleteInterestedParties([unused, customers]))
        .rejects.toMatchObject({ name: 'InterestedPartyIsOnlyPartyError', reason: 'INTERESTED_PARTY_IS_ONLY_PARTY' });

      expect((await services.withOrigin(adminOrigin).interestedParties.getInterestedParties(organizationId)).map((party) => party.id).toSorted())
        .toEqual([customers, unused].toSorted());
      expect((await services.withOrigin(adminOrigin).requirements.getRequirement(id))!.interestedParties).toHaveLength(1);
    });

    it('should allow deleting every party of a requirement in one call when the requirement keeps none of them', async () => {
      const customers = await createParty('Customers');
      const regulator = await createParty('Regulator');
      const other = await createParty('Other');
      await createRequirement([customers, regulator, other]);

      await services.withOrigin(adminOrigin).interestedParties.deleteInterestedParties([customers, regulator]);

      expect((await services.withOrigin(adminOrigin).interestedParties.getInterestedParties(organizationId)).map((party) => party.id)).toEqual([other]);
    });

    it('should delete a party no requirement is owed to', async () => {
      const unused = await createParty('Unused');

      await services.withOrigin(adminOrigin).interestedParties.deleteInterestedParties([unused]);

      expect(await services.withOrigin(adminOrigin).interestedParties.getInterestedParties(organizationId)).toEqual([]);
    });
  });

  describe('cascades', () => {
    it('should drop the links of a deleted requirement and keep the party', async () => {
      const customers = await createParty('Customers');
      const id = await createRequirement([customers]);

      await services.withOrigin(adminOrigin).requirements.deleteRequirements([id]);

      expect(await db.select().from(requirementInterestedParties).where(eq(requirementInterestedParties.requirementId, id))).toEqual([]);
      expect((await services.withOrigin(adminOrigin).interestedParties.getInterestedParties(organizationId)).map((party) => party.id)).toEqual([customers]);
    });

    it('should drop the parties and links of a deleted risk scope', async () => {
      const scopeId = await createScope('Doomed scope');
      const party = await createParty('Customers', scopeId);
      await createRequirement([party], scopeId);

      await services.withOrigin(adminOrigin).organizations.deleteOrganizations([scopeId]);

      expect(await db.select().from(interestedParties).where(eq(interestedParties.organizationId, scopeId))).toEqual([]);
      expect(await db.select().from(requirementInterestedParties).where(eq(requirementInterestedParties.interestedPartyId, party))).toEqual([]);
    });
  });

  describe('tenant isolation', () => {
    it('should keep a party invisible and untouchable from another tenant', async () => {
      const id = await createParty('Customers');
      const otherTenantId = await createTenant(services, adminUserId);
      const otherOrigin: EventOrigin = { type: 'client', userId: adminUserId, tenantId: otherTenantId };

      expect(await services.withOrigin(otherOrigin).interestedParties.getInterestedParties(organizationId)).toEqual([]);
      await expect(services.withOrigin(otherOrigin).interestedParties.updateInterestedParty(id, { name: 'Taken' })).rejects.toThrow('Access Denied');
      await services.withOrigin(otherOrigin).interestedParties.deleteInterestedParties([id]);

      expect((await services.withOrigin(adminOrigin).interestedParties.getInterestedParties(organizationId)).map((party) => party.name)).toEqual(['Customers']);
    });

    it('should refuse to create a party in a risk scope of another tenant', async () => {
      const otherTenantId = await createTenant(services, adminUserId);
      const otherOrigin: EventOrigin = { type: 'client', userId: adminUserId, tenantId: otherTenantId };

      await expect(services.withOrigin(otherOrigin).interestedParties.createInterestedParty({
        id: uuidv7(), organizationId, name: 'Intruder', description: null, kind: 'other',
      })).rejects.toThrow('Access Denied');
    });
  });
});
