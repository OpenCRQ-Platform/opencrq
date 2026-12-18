import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventOrigin, ObservationMessage } from '@app/module';
import {
  assetEvidenceSourceEffects,
  assetEvidenceSources,
  controlCapabilities,
  findingDefinitionMappingCalls,
  findingDefinitionMappingChanges,
  findingDefinitionMappings,
} from '@app/module';
import { eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HeldTx } from '../../helpers/held-transaction';
import { createTenantWithAdmin } from '../../helpers/factories';
import { fileObservations, weaknessMessage } from '../../helpers/finding-messages';
import { expectMappingDerived } from '../../helpers/mapping-derivation';
import { ruleInput } from '../../helpers/mapping-rules';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const SMB = 'SMB signing not required';

/** Whether a failed query failed on `pattern`, which the database error it wraps carries. */
const failedWith = (pattern: RegExp) => (error: unknown): boolean =>
  error instanceof Error && pattern.test(`${error.message} ${error.cause instanceof Error ? error.cause.message : ''}`);

describe('The mapping of a definition derived once per call', () => {
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let connectorOrigin: EventOrigin;
  let connectorId: string;
  let minute = 0;
  const scoped = () => services.withOrigin(adminOrigin).controlPoints;

  const capabilityIdOf = async (externalId: string): Promise<string> =>
    (await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, externalId)))[0].id;

  const asset = async (): Promise<string> => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({
      id, name: `Host ${id.slice(-6)}`, description: null, ownerId: null, exposure: 'internal', categoryId: 'host',
    });
    return id;
  };

  /** An OpenAEV weakness, each message a minute after the previous one. */
  const message = (id: string, assetId: string, extra: Partial<ObservationMessage> = {}): ObservationMessage => {
    minute += 1;
    return { ...weaknessMessage({ id, assetId, observedAt: new Date(Date.UTC(2026, 11, 1, 0, minute)), name: SMB }), ...extra };
  };

  const send = (...messages: Array<ObservationMessage>) => fileObservations(services.withOrigin(connectorOrigin), connectorId, messages);

  const effects = (...controls: Array<string>): Partial<ObservationMessage> => ({ effects: { degrades: controls.map((control) => ({ control })) } });

  const mapping = async () => (await db
    .select({ origin: findingDefinitionMappings.origin, source: findingDefinitionMappings.source, name: findingDefinitionMappings.ruleName, mode: findingDefinitionMappings.ruleMode, control: controlCapabilities.externalId })
    .from(findingDefinitionMappings)
    .innerJoin(controlCapabilities, eq(controlCapabilities.id, findingDefinitionMappings.capabilityId)))
    .map((row) => `${row.source ?? row.origin}:${row.control}${row.name === null ? '' : `:${row.name}:${row.mode}`}`).sort();

  /** Each line the log gains through `step`, as `change:cause:control`, sorted. */
  const loggedBy = async (step: () => Promise<unknown>): Promise<Array<string>> => {
    const logged = async () => db
      .select({ id: findingDefinitionMappingChanges.id, change: findingDefinitionMappingChanges.change, cause: findingDefinitionMappingChanges.cause, control: controlCapabilities.externalId })
      .from(findingDefinitionMappingChanges)
      .innerJoin(controlCapabilities, eq(controlCapabilities.id, findingDefinitionMappingChanges.capabilityId));
    const before = new Set((await logged()).map((line) => line.id));
    await step();
    return (await logged()).filter((line) => !before.has(line.id)).map(({ change, cause, control }) => `${change}:${cause}:${control}`).sort();
  };

  const counted = async () => (await db.execute<{ carriers: number }>(sql`
    SELECT coalesce(sum(carriers), 0)::int AS carriers FROM finding_definition_mapping_carriers`)).rows[0].carriers;

  beforeEach(async () => {
    await truncateAllTables(db);
    minute = 0;
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    connectorOrigin = { type: 'connector', serviceAccountId, tenantId };
    connectorId = (await services.withOrigin(connectorOrigin).integrationSettings.getConnectorId('openaev'))!;
  });

  afterEach(async () => {
    await expectMappingDerived();
  });

  it.each(['renamed', 'switched to replace'] as const)('should show the name and mode of a rule %s on the first report after the change, with another observation reported later before it', async (change) => {
    const [first, second] = [await asset(), await asset()];
    const ndr = await capabilityIdOf('NDR');
    const input = ruleInput('SMB is a network matter', ndr, { name: { match: 'exact', value: SMB } });
    const { id } = await scoped().createMappingRule(input);
    await send(message('obs-1', first, effects('OSH')));
    await send(message('obs-2', second, effects('OSH')));
    expect(await mapping()).toEqual(['openaev:OSH', 'rule:NDR:SMB is a network matter:add']);

    await scoped().updateMappingRule(id, change === 'renamed' ? { ...input, name: 'SMB is a perimeter matter' } : { ...input, mode: 'replace' });
    await send(message('obs-1', first, effects('OSH')));

    expect(await mapping()).toEqual(change === 'renamed'
      ? ['openaev:OSH', 'rule:NDR:SMB is a perimeter matter:add']
      : ['openaev:OSH', 'rule:NDR:SMB is a network matter:replace']);
  });

  it('should log nothing when one call closes an observation and opens another carrying the same value on the definition', async () => {
    const [first, second] = [await asset(), await asset()];
    await send(message('obs-1', first, effects('OSH')));

    expect(await loggedBy(() => send(message('obs-1', first, { ...effects('OSH'), status: 'fixed' }), message('obs-2', second, effects('OSH'))))).toEqual([]);
    expect(await mapping()).toEqual(['openaev:OSH']);
    expect(await counted()).toBe(1);
  });

  it('should log each value with its own cause when one call closes an observation and opens another', async () => {
    const [first, second] = [await asset(), await asset()];
    await send(message('obs-1', first, effects('OSH')));

    expect(await loggedBy(() => send(message('obs-1', first, { ...effects('OSH'), status: 'fixed' }), message('obs-2', second, effects('SEG'))))).toEqual([
      'added:source_asserted:SEG', 'fell:source_closed:OSH',
    ]);
    expect(await mapping()).toEqual(['openaev:SEG']);
  });

  it('should derive a closing by a message, then a reopening, each in its own call', async () => {
    const assetId = await asset();
    await scoped().createMappingRule(ruleInput('SMB is a host matter', await capabilityIdOf('OSH'), { name: { match: 'exact', value: SMB } }));
    await send(message('obs-1', assetId));

    expect(await loggedBy(() => send(message('obs-1', assetId, { status: 'fixed' })))).toEqual(['fell:source_closed:OSH']);
    expect(await counted()).toBe(0);
    expect(await loggedBy(() => send(message('obs-1', assetId)))).toEqual(['added:rule_applied:OSH']);
    expect(await mapping()).toEqual(['rule:OSH:SMB is a host matter:add']);
  });

  it('should keep the value of an observation that follows its asset, closing the one it left after the call derived', async () => {
    const [first, second] = [await asset(), await asset()];
    await scoped().createMappingRule(ruleInput('SMB is a host matter', await capabilityIdOf('OSH'), { name: { match: 'exact', value: SMB } }));
    await send(message('obs-1', first));

    expect(await loggedBy(() => send(message('obs-1', second)))).toEqual([]);
    expect((await db.select({ status: assetEvidenceSources.status }).from(assetEvidenceSources)).map((row) => row.status).sort()).toEqual(['not_reported', 'open']);
    expect(await counted()).toBe(1);
    expect(await mapping()).toEqual(['rule:OSH:SMB is a host matter:add']);
  });

  it('should leave neither values nor a mapping behind a call whose transaction fails after its writes', async () => {
    const assetId = await asset();
    await scoped().createMappingRule(ruleInput('SMB is a host matter', await capabilityIdOf('OSH'), { name: { match: 'exact', value: SMB } }));
    const failure = new Error('after the writes');

    await expect(db.transaction(async (tx) => {
      await fileObservations(createTestServices(tx).withOrigin(connectorOrigin), connectorId, [message('obs-1', assetId)]);
      expect((await tx.select({ id: findingDefinitionMappings.id }).from(findingDefinitionMappings))).toHaveLength(1);
      throw failure;
    })).rejects.toBe(failure);

    expect(await mapping()).toEqual([]);
    expect(await counted()).toBe(0);
    expect((await db.execute(sql`SELECT 1 FROM observation_rule_effects`)).rows).toEqual([]);
  });

  it('should refuse to commit a call that never derived, and a write to an observation the open call did not register', async () => {
    const assetId = await asset();
    await send(message('obs-1', assetId, effects('OSH')));
    const [held] = await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources);

    await expect(db.transaction(async (tx) => {
      await tx.insert(findingDefinitionMappingCalls).values({ id: held.id, tenantId });
      await tx.execute(sql`DELETE FROM asset_evidence_source_effects WHERE asset_evidence_source_id = ${held.id}`);
    })).rejects.toSatisfy(failedWith(/never derived/));
    await expect(db.transaction(async (tx) => {
      await tx.insert(findingDefinitionMappingCalls).values({ id: uuidv7(), tenantId });
      await tx.execute(sql`UPDATE asset_evidence_sources SET status = 'fixed' WHERE id = ${held.id}`);
    })).rejects.toSatisfy(failedWith(/did not register/));

    expect(await mapping()).toEqual(['openaev:OSH']);
  });

  it('should write the mapping of each definition a call touches once, however many of its statements moved it', async () => {
    const assetId = await asset();
    const names = ['SMB signing not required', 'Telnet enabled', 'Guest account enabled'];
    await send(...names.map((name, index) => ({ ...message(`obs-${index}`, assetId, effects('OSH')), subject: { name } })));
    const writes = async (tx: Pick<typeof db, 'execute'>) => (await tx.execute<{ writes: number }>(sql`
      SELECT (n_tup_ins + n_tup_upd + n_tup_del)::int AS writes FROM pg_stat_xact_user_tables WHERE relname = 'finding_definition_mappings'`)).rows[0].writes;

    const logged = await loggedBy(() => db.transaction(async (tx) => {
      const before = await writes(tx);
      await fileObservations(createTestServices(tx).withOrigin(connectorOrigin), connectorId,
        names.map((name, index) => ({ ...message(`obs-${index}`, assetId, { ...effects('SEG'), status: 'fixed' }), subject: { name } })));
      expect(await writes(tx) - before).toBe(names.length);
    }));

    expect(logged).toEqual(names.map(() => 'fell:source_changed:OSH'));
    expect(await mapping()).toEqual([]);
  });

  it('should commit a call that changes nothing, from messages older than or the same as what is held', async () => {
    const assetId = await asset();
    const stale = message('obs-1', assetId, effects('SEG'));
    const latest = message('obs-1', assetId, effects('OSH'));
    await send(latest);

    expect(await loggedBy(() => db.transaction(async (tx) => {
      const scopedTx = createTestServices(tx).withOrigin(connectorOrigin);
      await fileObservations(scopedTx, connectorId, []);
      expect((await scopedTx.supportingAssets.applyObservations(connectorId, [stale])).map(({ answer }) => answer))
        .toEqual([{ outcome: 'ignored', reason: 'older' }]);
    }))).toEqual([]);
    expect(await loggedBy(() => send(latest))).toEqual([]);
    expect(await mapping()).toEqual(['openaev:OSH']);
    expect(await counted()).toBe(1);
  });

  it('should refuse a second call in the transaction of a live writer, leaving no call open', async () => {
    const [first, second] = [await asset(), await asset()];

    await expect(db.transaction(async (tx) => {
      const scopedTx = createTestServices(tx).withOrigin(connectorOrigin);
      await fileObservations(scopedTx, connectorId, [message('obs-1', first, effects('OSH'))]);
      await fileObservations(scopedTx, connectorId, [message('obs-2', second, effects('SEG'))]);
    })).rejects.toSatisfy(failedWith(/locks findings in one step/));
    expect(await mapping()).toEqual([]);

    await send(message('obs-2', second, effects('SEG')));
    expect(await mapping()).toEqual(['openaev:SEG']);
  });

  it('should leave nothing of a call rolled back to a savepoint while it was open', async () => {
    const assetId = await asset();
    await send(message('obs-1', assetId, effects('OSH')));
    const [held] = await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources);
    const failure = new Error('inside the savepoint');

    await db.transaction(async (tx) => {
      await expect(tx.transaction(async (savepoint) => {
        await savepoint.insert(findingDefinitionMappingCalls).values({ id: held.id, tenantId });
        await savepoint.execute(sql`DELETE FROM asset_evidence_source_effects WHERE asset_evidence_source_id = ${held.id}`);
        throw failure;
      })).rejects.toBe(failure);
      await fileObservations(createTestServices(tx).withOrigin(connectorOrigin), connectorId, [message('obs-1', assetId, effects('OSH', 'SEG'))]);
    });

    expect(await mapping()).toEqual(['openaev:OSH', 'openaev:SEG']);
  });

  it('should count at the upgrade what the open observations carry', async () => {
    const [first, second] = [await asset(), await asset()];
    await scoped().createMappingRule(ruleInput('SMB is a host matter', await capabilityIdOf('OSH'), { name: { match: 'exact', value: SMB } }));
    await scoped().createMappingRule({ ...ruleInput('SMB is a network matter', await capabilityIdOf('NDR'), { name: { match: 'exact', value: SMB } }), mode: 'replace' });
    await send(message('obs-1', first, effects('SEG')), message('obs-2', second, effects('OSH')));
    await send(message('obs-3', first, effects('SEG')));
    await send(message('obs-3', first, { ...effects('SEG'), status: 'fixed' }));
    const backfill = readFileSync(join(import.meta.dirname, '../../../../module/src/db/migrations/0079_mapping_derived_once_per_call.sql'), 'utf8')
      .split('--> statement-breakpoint')
      .filter((statement) => statement.includes('INSERT INTO finding_definition_mapping_carriers') && !statement.includes('CREATE'));
    expect(backfill).toHaveLength(1);

    await db.execute(sql`DELETE FROM finding_definition_mapping_carriers`);
    await db.execute(sql.raw(backfill[0]));
    expect(await counted()).toBeGreaterThan(0);
  });

  describe('a batch whose observations carry nothing', () => {
    /** The observations filing `messages` in `tx` registers for a call of the mapping. */
    const registeredIn = async (tx: HeldTx, messages: Array<ObservationMessage>): Promise<number> => {
      const inserted = async () => (await tx.execute<{ n: number }>(sql`
        SELECT n_tup_ins::int AS n FROM pg_stat_xact_user_tables WHERE relname = 'finding_definition_mapping_calls'`)).rows[0].n;
      const before = await inserted();
      await fileObservations(createTestServices(tx).withOrigin(connectorOrigin), connectorId, messages);
      return (await inserted()) - before;
    };

    const registeredBy = (...messages: Array<ObservationMessage>): Promise<number> => db.transaction((tx) => registeredIn(tx, messages));

    const changes = async () => (await db.select({ id: findingDefinitionMappingChanges.id }).from(findingDefinitionMappingChanges)).length;

    it('should register nothing and leave the mapping, the log and the counts as they were', async () => {
      const [first, second, third] = [await asset(), await asset(), await asset()];
      await send(message('obs-1', first, effects('OSH')), message('obs-2', second));
      const before = { mapping: await mapping(), changes: await changes(), counted: await counted() };

      expect(await registeredBy(message('obs-2', second), message('obs-3', third))).toBe(0);

      expect({ mapping: await mapping(), changes: await changes(), counted: await counted() }).toEqual(before);
    });

    it('should register the whole batch when one message of it carries', async () => {
      const [first, second, third] = [await asset(), await asset(), await asset()];

      expect(await registeredBy(message('obs-1', first), message('obs-2', second, effects('SEG')), message('obs-3', third))).toBe(3);

      expect(await mapping()).toEqual(['openaev:SEG']);
    });

    it('should drop what an observation carried when its message no longer names it', async () => {
      const assetId = await asset();
      await send(message('obs-1', assetId, effects('OSH')));

      expect(await registeredBy(message('obs-1', assetId))).toBe(1);

      expect(await mapping()).toEqual([]);
    });

    it('should drop what an observation carried when a message fixes it', async () => {
      const assetId = await asset();
      await send(message('obs-1', assetId, effects('OSH')));

      expect(await registeredBy(message('obs-1', assetId, { status: 'fixed' }))).toBe(1);

      expect(await mapping()).toEqual([]);
    });

    it('should drop what a rule added to an observation when its message no longer matches the rule', async () => {
      const assetId = await asset();
      const input = ruleInput('SMB is a network matter', await capabilityIdOf('NDR'), { name: { match: 'exact', value: SMB } });
      const { id } = await scoped().createMappingRule(input);
      await send(message('obs-1', assetId));
      await scoped().updateMappingRule(id, { ...input, enabled: false });

      expect(await registeredBy(message('obs-1', assetId))).toBe(1);

      expect(await mapping()).toEqual([]);
    });

    it.each([
      ['what it carried follows it', effects('OSH'), ['openaev:OSH'], 1],
      ['it carries nothing on its new asset', {}, [], 0],
    ] as const)('should map an observation moved to another asset when %s', async (_case, carried, expected, registered) => {
      const [first, second] = [await asset(), await asset()];
      await send(message('obs-1', first, effects('OSH')));

      expect(await registeredBy(message('obs-1', second, carried))).toBe(registered);

      expect(await mapping()).toEqual(expected);
      expect(await counted()).toBe(expected.length);
    });

    it('should derive what an observation carries when it is written outside a call, after the call was skipped', async () => {
      const assetId = await asset();
      const osh = await capabilityIdOf('OSH');

      await db.transaction(async (tx) => {
        expect(await registeredIn(tx, [message('obs-1', assetId)])).toBe(0);
        const [held] = await tx.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources);
        await tx.insert(assetEvidenceSourceEffects).values({ id: uuidv7(), tenantId, assetEvidenceSourceId: held.id, capabilityId: osh });
      });

      expect(await mapping()).toEqual(['openaev:OSH']);
    });
  });
});
