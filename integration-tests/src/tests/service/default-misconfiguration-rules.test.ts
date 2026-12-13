import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin } from '@app/module';
import { controlCapabilities, defaultMisconfigurationRuleId, measurementRules, measurementRuleTechniques, seedDefaultMeasurementRules } from '@app/module';
import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { legacyRuleInput } from '../../helpers/mapping-rules';

const services = createTestServices(db);

const migration = (): string => readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0053_default_rules_follow_the_promise.sql'), 'utf8');

/** The statement of the techniques migration that gives the existing default rules their techniques. */
const techniquesBackfill = (): string => readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0054_misconfiguration_rule_techniques.sql'), 'utf8')
  .split('--> statement-breakpoint')
  .map((statement) => statement.trim())
  .find((statement) => statement.includes('INSERT INTO measurement_rule_techniques'))!;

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
      ruleGroupId: defaultMisconfigurationRuleId(tenantId, { check: 'tls-pqc', kind }),
      tenantId,
      name: kind === 'ca_on_p256' ? 'tls-pqc: certificate authority on P-256' : 'tls-pqc: key below the transition floor',
      type: 'misconfiguration' as const,
      capabilityId: dit,
      enabled: true,
      isDefault: true,
      misconfigurationCheck: 'tls-pqc' as const,
      misconfigurationKind: kind,
      definitionKind: 'expectation' as const,
      codeMatch: 'exact' as const,
      codeValue: kind === 'ca_on_p256' ? 'ca_off_p256' : 'key_above_transition_floor',
    })));
  };

  const ownRule = async (name: string, kind: 'ca_on_p256' | 'no_tls13', capabilityExternalId: string) =>
    services.withOrigin(adminOrigin).controlPoints.createMappingRule(legacyRuleInput({ name, capabilityId: await capabilityIdOf(capabilityExternalId), enabled: true, check: 'tls-pqc', kind }));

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
    await services.withOrigin(adminOrigin).controlPoints.setMeasurementRuleEnabled(noTls13.ruleGroupId, false);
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

  describe('their techniques', () => {
    /** Each default misconfiguration rule's techniques, as `kind: T1557 prevent, ...`, by kind. */
    const techniquesOf = async () => (await services.withOrigin(adminOrigin).controlPoints.listMeasurementRulesWithMatches())
      .filter((rule) => rule.isDefault)
      .flatMap((rule) => rule.controls)
      .filter((rule) => rule.type === 'misconfiguration')
      .map((rule) => `${rule.misconfigurationKind}: ${rule.techniques.map((technique) => `${technique.techniqueExternalId} ${technique.function}`).sort().join(', ')}`)
      .sort();

    const DEFAULTS = [
      'legacy_protocol: T1557 prevent',
      'no_hybrid_key_exchange: T1020.001 renders_unusable, T1040 renders_unusable, T1557 renders_unusable',
      'no_tls13: T1040 renders_unusable, T1557 renders_unusable',
      'weak_certificate: T1557 prevent',
    ];

    it('gives an existing tenant the default techniques on its default rules, disabled ones included', async () => {
      await db.delete(measurementRuleTechniques).where(eq(measurementRuleTechniques.tenantId, tenantId));
      const legacy = (await services.withOrigin(adminOrigin).controlPoints.listMeasurementRules()).find((rule) => rule.misconfigurationKind === 'legacy_protocol')!;
      await services.withOrigin(adminOrigin).controlPoints.setMeasurementRuleEnabled(legacy.ruleGroupId, false);

      await db.execute(sql.raw(techniquesBackfill()));

      expect(await techniquesOf()).toEqual(DEFAULTS);
    });

    it('leaves alone a default rule that no longer targets the default control, and a rule a tenant created', async () => {
      await db.delete(measurementRuleTechniques).where(eq(measurementRuleTechniques.tenantId, tenantId));
      await db.update(measurementRules).set({ capabilityId: await capabilityIdOf('PKI') })
        .where(and(eq(measurementRules.tenantId, tenantId), eq(measurementRules.isDefault, true), eq(measurementRules.misconfigurationKind, 'weak_certificate')));
      const { id } = await ownRule('Ours: CA on P-256', 'ca_on_p256', 'DIT');

      await db.execute(sql.raw(techniquesBackfill()));

      expect((await techniquesOf()).find((line) => line.startsWith('weak_certificate'))).toBe('weak_certificate: ');
      expect((await services.withOrigin(adminOrigin).controlPoints.listMeasurementRulesWithMatches()).find((rule) => rule.id === id)?.controls[0]?.techniques).toEqual([]);
    });

    it('keeps the techniques a tenant took off a default rule through every later seed', async () => {
      const rule = (await services.withOrigin(adminOrigin).controlPoints.listMeasurementRulesWithMatches()).find((candidate) => candidate.controls[0]?.misconfigurationKind === 'no_hybrid_key_exchange')!;
      await services.withOrigin(adminOrigin).controlPoints.updateMappingRule(rule.id, legacyRuleInput({
        name: rule.name, capabilityId: rule.controls[0]!.capabilityId, enabled: true, check: 'tls-pqc', kind: 'no_hybrid_key_exchange', techniques: [],
      }));

      await seedDefaultMeasurementRules(db);

      expect((await techniquesOf()).find((line) => line.startsWith('no_hybrid_key_exchange'))).toBe('no_hybrid_key_exchange: ');
    });

    it('changes nothing when the backfill runs again', async () => {
      await db.execute(sql.raw(techniquesBackfill()));

      expect(await techniquesOf()).toEqual(DEFAULTS);
    });
  });
});
