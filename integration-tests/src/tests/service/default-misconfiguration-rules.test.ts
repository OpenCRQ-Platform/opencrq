import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin } from '@app/module';
import { controlCapabilities, defaultMisconfigurationRuleId, measurementRules, seedDefaultMeasurementRules } from '@app/module';
import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const migration = (): string => readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0046_default_rules_follow_the_promise.sql'), 'utf8');

const capabilityIdOf = async (externalId: string): Promise<string> =>
  (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId)))[0].id;

describe('the default misconfiguration rules', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;

  /** Each misconfiguration rule of the tenant, as `name: kind -> control (default, enabled)`, by name. */
  const rulesOf = async () => (await services.withOrigin(adminOrigin).controlPoints.listMeasurementRules())
    .filter((rule) => rule.type === 'misconfiguration')
    .map((rule) => `${rule.name}: ${rule.misconfigurationKind} -> ${rule.capabilityExternalId}${rule.isDefault ? ' default' : ''}${rule.enabled ? '' : ' disabled'}`)
    .sort();

  /** Puts the tenant's default rules back as they were before the migration: six, no TLS 1.3 against DIT. */
  const rewindToFormerDefaults = async () => {
    const dit = await capabilityIdOf('DIT');
    await db.update(measurementRules).set({ capabilityId: dit })
      .where(and(eq(measurementRules.tenantId, tenantId), eq(measurementRules.isDefault, true), eq(measurementRules.misconfigurationKind, 'no_tls13')));
    await db.insert(measurementRules).values((['ca_on_p256', 'key_below_transition_floor'] as const).map((kind) => ({
      id: defaultMisconfigurationRuleId(tenantId, { check: 'tls-pqc', kind }),
      tenantId,
      name: kind === 'ca_on_p256' ? 'tls-pqc: certificate authority on P-256' : 'tls-pqc: key below the transition floor',
      type: 'misconfiguration' as const,
      capabilityId: dit,
      enabled: true,
      isDefault: true,
      misconfigurationCheck: 'tls-pqc' as const,
      misconfigurationKind: kind,
    })));
  };

  const ownRule = async (name: string, kind: 'ca_on_p256' | 'no_tls13', capabilityExternalId: string) =>
    services.withOrigin(adminOrigin).controlPoints.createMisconfigurationRule({ name, capabilityId: await capabilityIdOf(capabilityExternalId), enabled: true, check: 'tls-pqc', kind });

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
  });

  it('gives a new tenant no rule for the quantum-only defects and counts no TLS 1.3 against the post-quantum key exchange layer', async () => {
    expect(await rulesOf()).toEqual([
      'tls-pqc: legacy protocol accepted: legacy_protocol -> DIT default',
      'tls-pqc: no TLS 1.3: no_tls13 -> DIT-PQC default',
      'tls-pqc: no hybrid key exchange: no_hybrid_key_exchange -> DIT-PQC default',
      'tls-pqc: weak certificate: weak_certificate -> DIT default',
    ]);
  });

  it('removes the quantum-only defaults of an existing tenant and moves its no TLS 1.3 default to the layer, disabled as the tenant left it', async () => {
    await rewindToFormerDefaults();
    const noTls13 = (await services.withOrigin(adminOrigin).controlPoints.listMeasurementRules()).find((rule) => rule.isDefault && rule.misconfigurationKind === 'no_tls13')!;
    await services.withOrigin(adminOrigin).controlPoints.setMeasurementRuleEnabled(noTls13.id, false);
    await ownRule('Our CA policy', 'ca_on_p256', 'PKI');

    await db.execute(sql.raw(migration()));
    await seedDefaultMeasurementRules(db);

    expect(await rulesOf()).toEqual([
      'Our CA policy: ca_on_p256 -> PKI',
      'tls-pqc: legacy protocol accepted: legacy_protocol -> DIT default',
      'tls-pqc: no TLS 1.3: no_tls13 -> DIT-PQC default disabled',
      'tls-pqc: no hybrid key exchange: no_hybrid_key_exchange -> DIT-PQC default',
      'tls-pqc: weak certificate: weak_certificate -> DIT default',
    ]);
  });

  it('drops the no TLS 1.3 default of a tenant whose own rule already counts it against the layer, keeping that rule', async () => {
    await rewindToFormerDefaults();
    await ownRule('Ours: no TLS 1.3', 'no_tls13', 'DIT-PQC');

    await db.execute(sql.raw(migration()));
    await seedDefaultMeasurementRules(db);

    expect((await rulesOf()).filter((rule) => rule.includes('no_tls13'))).toEqual(['Ours: no TLS 1.3: no_tls13 -> DIT-PQC']);
  });

  it('changes nothing when run again', async () => {
    await rewindToFormerDefaults();

    await db.execute(sql.raw(migration()));
    const once = await rulesOf();
    await db.execute(sql.raw(migration()));

    expect(await rulesOf()).toEqual(once);
  });

  it('keeps a rule a tenant created for a quantum-only defect on the control it chose', async () => {
    await rewindToFormerDefaults();
    await db.delete(measurementRules).where(and(eq(measurementRules.tenantId, tenantId), eq(measurementRules.misconfigurationKind, 'ca_on_p256')));
    const { id } = await ownRule('Ours: CA on P-256', 'ca_on_p256', 'DIT');

    await db.execute(sql.raw(migration()));

    expect((await services.withOrigin(adminOrigin).controlPoints.listMeasurementRules()).find((rule) => rule.id === id))
      .toMatchObject({ misconfigurationKind: 'ca_on_p256', capabilityExternalId: 'DIT', enabled: true, isDefault: false });
  });
});
