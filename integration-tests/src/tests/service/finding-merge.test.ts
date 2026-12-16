import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { EventOrigin } from '@app/module';
import {
  assetEvidence, assetEvidenceHistory, assetEvidenceSourceEffects, assetEvidenceSourceEvents, assetEvidenceSources, assetEvidenceVerdicts, assetTechniqueScores,
  controlCapabilities, cve, decodeObservationJournalValue, entryOpenings, findingDefinitionMappingChanges, findingDefinitionMappings, findingScoreHistory, mergeFindings,
  mitreTechniques, supportingAssetManualValues, supportingAssetSources,
} from '@app/module';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { cveMessage, fileObservations, techniqueMessage, tlsPqcMessage } from '../../helpers/finding-messages';
import { db, pool } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';
import { withDefinition } from '../../helpers/finding-definitions';
import { expectMappingDerived } from '../../helpers/mapping-derivation';

const services = createTestServices(db);

const MIGRATION = fileURLToPath(new URL('../../../../module/src/db/migrations/0070_one_finding_per_asset_and_definition.sql', import.meta.url));
/** The statement the upgrade merges every finding sharing an asset and a definition with. */
const UPGRADE_STATEMENT = readFileSync(MIGRATION, 'utf8')
  .split('--> statement-breakpoint')
  .find((statement) => statement.includes('DO $merge$'))!;

type FoldCount = Awaited<ReturnType<typeof mergeFindings>>;

const MERGED_BY = { userId: uuidv7(), serviceAccountId: null };

/** The upgrade, with the fold it reports. */
const upgrade = async (): Promise<FoldCount> => {
  const client = await pool.connect();
  const notices: Array<string> = [];
  const listen = (notice: { message?: string }) => notices.push(notice.message ?? '');
  client.on('notice', listen);
  try {
    await client.query(UPGRADE_STATEMENT);
  } finally {
    client.off('notice', listen);
    client.release();
  }
  const [, folded, differing] = notices.map((notice) => /(\d+) observations folded, (\d+) of them differing/.exec(notice)).find((match) => match !== null) ?? [];
  return { folded: Number(folded), differing: Number(differing) };
};

/** What the product merges at run time, given the pairs the upgrade forms. */
const mergeAsTheProductDoes = async (): Promise<FoldCount> => {
  const { rows } = await db.execute<{ id: string, survivor_id: string }>(sql`
    select g.id, g.survivor_id
    from (
      select e.id, first_value(e.id) over w as survivor_id, row_number() over w as rank
      from asset_evidence e
      window w as (partition by e.supporting_asset_id, e.definition_id order by e.created_at, e.id)
    ) g
    where g.rank > 1
  `);
  return mergeFindings(db, rows.map(({ id }) => id), rows.map(({ survivor_id: survivorId }) => survivorId), { actor: MERGED_BY });
};

const at = (day: number, hour = 10) => new Date(Date.UTC(2026, 10, day, hour));

afterEach(expectMappingDerived);

describe.each([
  ['the upgrade', upgrade],
  ['a merge of findings', mergeAsTheProductDoes],
])('one finding per asset and definition, merged by %s', (_name, merge) => {
  /**
   * Lets `write` lay findings down as the product stored them before one finding stood per asset and
   * definition, then merges them.
   */
  const upgradeFrom = async (write: () => Promise<void>): Promise<FoldCount> => {
    await db.execute(sql`alter table asset_evidence drop constraint asset_evidence_uq`);
    try {
      await write();
      return await merge();
    } finally {
      await db.execute(sql`alter table asset_evidence add constraint asset_evidence_uq unique (supporting_asset_id, definition_id)`);
    }
  };

  let tenantId: string;
  let origin: EventOrigin;
  let userId: string;
  let assetId: string;

  const asset = async (assetOrigin: EventOrigin = origin) => {
    const id = uuidv7();
    await services.withOrigin(assetOrigin).supportingAssets.createSupportingAsset({
      id, name: `Host ${id.slice(-6)}`, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host',
    });
    return id;
  };

  /** A failed TLS 1.3 check on a port, filed under the one definition every port of it shares. */
  const checkFinding = async (port: number, createdAt: Date, options: { supportingAssetId?: string, tenantId?: string, markingRefs?: Array<string> } = {}) => {
    const id = uuidv7();
    await db.insert(assetEvidence).values(await withDefinition({
      id,
      tenantId: options.tenantId ?? tenantId,
      supportingAssetId: options.supportingAssetId ?? assetId,
      misconfigurationCheck: 'tls-pqc',
      misconfigurationKind: 'no_tls13',
      misconfigurationPort: port,
      createdAt,
      markingRefs: options.markingRefs ?? [],
    }));
    return id;
  };

  const observation = async (findingId: string, port: number, observedAt: Date, options: { exposed?: boolean, findingTenantId?: string, sourceFindingId?: string, status?: 'open' | 'fixed' | 'not_reported', reason?: string, runId?: string, runName?: string } = {}) => {
    const id = uuidv7();
    const exposed = options.exposed ?? true;
    await db.insert(assetEvidenceSources).values({
      id,
      tenantId: options.findingTenantId ?? tenantId,
      assetEvidenceId: findingId,
      sourceFindingId: options.sourceFindingId ?? `oaev-asset:tls-pqc:no_tls13:${port}`,
      source: 'openaev',
      status: options.status ?? 'open',
      result: exposed ? 'fail' : 'pass',
      isExposed: exposed,
      observedAt,
      firstSeenAt: observedAt,
      lastSeenAt: observedAt,
      evaluatedAt: observedAt,
      scope: `tls-pqc:oaev-asset:${port}`,
      reason: options.reason ?? null,
      runId: options.runId ?? null,
      runName: options.runName ?? null,
    });
    return id;
  };

  const verdict = (findingId: string, isExposed: boolean, observedAt: Date, findingTenantId = tenantId) => db.insert(assetEvidenceVerdicts).values({
    id: uuidv7(), tenantId: findingTenantId, assetEvidenceId: findingId, isExposed, observedAt, recordedAt: observedAt,
  });

  const history = (
    findingId: string,
    state: 'applicable' | 'dismissed',
    origin_: 'exposed' | 'not_exposed' | 'no_longer_reported' | 'user',
    stateChangedAt: Date,
    dismissal: { dismissalType?: 'false_positive' | 'risk_accepted', dismissalReasonCode?: 'detection_error' } = {},
  ) => db.insert(assetEvidenceHistory).values({
    id: uuidv7(), tenantId, assetEvidenceId: findingId, state, origin: origin_, stateChangedAt, observedAt: origin_ === 'user' ? null : stateChangedAt, ...dismissal,
  });

  const findingsOn = async (supportingAssetId = assetId) => db
    .select({
      id: assetEvidence.id,
      definitionId: assetEvidence.definitionId,
      currentState: assetEvidence.currentState,
      currentStateOrigin: assetEvidence.currentStateOrigin,
      reappearanceCount: assetEvidence.reappearanceCount,
      markingRefs: assetEvidence.markingRefs,
      latestVerdictExposed: assetEvidence.latestVerdictExposed,
    })
    .from(assetEvidence)
    .where(eq(assetEvidence.supportingAssetId, supportingAssetId));

  const countOf = async (table: typeof assetEvidenceSources | typeof assetEvidenceVerdicts | typeof assetEvidenceHistory, findingIds: Array<string>) =>
    (await db.select({ value: count() }).from(table).where(inArray(table.assetEvidenceId, findingIds)))[0].value;

  const linesOf = async (observationId: string) => db
    .select({ field: assetEvidenceSourceEvents.field, oldValue: assetEvidenceSourceEvents.oldValue, newValue: assetEvidenceSourceEvents.newValue, handedOverFrom: assetEvidenceSourceEvents.handedOverFrom })
    .from(assetEvidenceSourceEvents)
    .where(eq(assetEvidenceSourceEvents.assetEvidenceSourceId, observationId))
    .orderBy(asc(assetEvidenceSourceEvents.createdAt), asc(assetEvidenceSourceEvents.field), asc(assetEvidenceSourceEvents.id));

  const historyOf = async (findingId: string) => db
    .select({ origin: assetEvidenceHistory.origin, state: assetEvidenceHistory.state, sourceId: assetEvidenceHistory.assetEvidenceSourceId })
    .from(assetEvidenceHistory)
    .where(eq(assetEvidenceHistory.assetEvidenceId, findingId))
    .orderBy(asc(assetEvidenceHistory.stateChangedAt), asc(assetEvidenceHistory.id));

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    tenantId = setup.tenantId;
    origin = setup.origin;
    userId = setup.userId;
    assetId = await asset();
  });

  it('keeps the oldest finding of an asset and a definition, with the observations and runs of every finding merged into it', async () => {
    let ids: Array<string> = [];
    let observationsBefore = 0;
    let runsBefore = 0;
    await upgradeFrom(async () => {
      ids = [await checkFinding(8443, at(3)), await checkFinding(443, at(1)), await checkFinding(10443, at(2))];
      for (const [index, id] of ids.entries()) {
        await observation(id, [8443, 443, 10443][index], at(5 + index));
        await verdict(id, true, at(5 + index));
        await verdict(id, true, at(6 + index));
        await history(id, 'applicable', 'exposed', at(5 + index));
      }
      observationsBefore = await countOf(assetEvidenceSources, ids);
      runsBefore = await countOf(assetEvidenceVerdicts, ids);
    });

    const findings = await findingsOn();
    expect(findings.map(({ id }) => id)).toEqual([ids[1]]);
    expect([await countOf(assetEvidenceSources, ids), await countOf(assetEvidenceVerdicts, ids)]).toEqual([observationsBefore, runsBefore]);
    expect(await countOf(assetEvidenceSources, [ids[1]])).toBe(3);
    expect(findings[0].latestVerdictExposed).toBe(true);
  });

  it('refuses a second finding on an asset and a definition', async () => {
    await checkFinding(443, at(1));

    await expect(checkFinding(8443, at(2))).rejects.toThrow();
  });

  it('gives each port its own observation, the port its finding was found on when the observation named none', async () => {
    await upgradeFrom(async () => {
      const first = await checkFinding(443, at(1));
      const second = await checkFinding(8443, at(2));
      await observation(first, 443, at(3));
      await db.insert(assetEvidenceSources).values({
        id: uuidv7(), tenantId, assetEvidenceId: second, sourceFindingId: 'oaev-asset:tls-pqc:no_tls13:8443', source: 'openaev', result: 'fail', observedAt: at(3),
      });
    });

    // The surviving finding's own observation keeps reading its port from the finding.
    const ports = await db.select({ id: assetEvidenceSources.id, port: assetEvidenceSources.locationPort }).from(assetEvidenceSources).orderBy(asc(assetEvidenceSources.locationPort));
    expect(ports.map(({ port }) => port)).toEqual([8443, null]);
    // The upgrade ran before observations kept a journal.
    expect(await db.select({
      observationId: assetEvidenceSourceEvents.assetEvidenceSourceId,
      field: assetEvidenceSourceEvents.field,
      oldValue: assetEvidenceSourceEvents.oldValue,
      newValue: assetEvidenceSourceEvents.newValue,
      userId: assetEvidenceSourceEvents.userId,
      serviceAccountId: assetEvidenceSourceEvents.serviceAccountId,
    }).from(assetEvidenceSourceEvents)).toEqual(merge === upgrade ? [] : [
      { observationId: ports[0].id, field: 'location_port', oldValue: null, newValue: '8443', ...MERGED_BY },
    ]);
  });

  it('folds two observations of one source finding into the latest observed, widened to both, and counts the port it drops', async () => {
    let latest = '';
    let dropped = '';
    const folded = await upgradeFrom(async () => {
      const first = await checkFinding(443, at(1));
      const second = await checkFinding(8443, at(2));
      dropped = await observation(first, 443, at(3), { sourceFindingId: 'legacy-id' });
      latest = await observation(second, 8443, at(9), { sourceFindingId: 'legacy-id' });
      await db.update(assetEvidenceSources).set({ firstSeenAt: at(2) }).where(eq(assetEvidenceSources.assetEvidenceId, first));
    });

    const kept = await db.select({ id: assetEvidenceSources.id, firstSeenAt: assetEvidenceSources.firstSeenAt, lastSeenAt: assetEvidenceSources.lastSeenAt }).from(assetEvidenceSources);
    expect(kept).toEqual([{ id: latest, firstSeenAt: at(2), lastSeenAt: at(9) }]);
    expect(folded).toEqual({ folded: 1, differing: 1 });
    // The port each observation was made on is its finding's: the one folded was made on 443.
    expect(await linesOf(latest)).toEqual(merge === upgrade ? [] : [
      { field: 'location_port', oldValue: '443', newValue: '8443', handedOverFrom: dropped },
      { field: 'scope', oldValue: '"tls-pqc:oaev-asset:443"', newValue: '"tls-pqc:oaev-asset:8443"', handedOverFrom: dropped },
      { field: 'location_port', oldValue: null, newValue: '8443', handedOverFrom: null },
    ]);
  });

  it('folds two closings of one source finding into the latest', async () => {
    let latest = '';
    await upgradeFrom(async () => {
      const first = await checkFinding(443, at(1));
      const second = await checkFinding(8443, at(2));
      await observation(first, 443, at(3), { sourceFindingId: 'legacy-id', status: 'not_reported' });
      latest = await observation(second, 8443, at(9), { sourceFindingId: 'legacy-id', status: 'not_reported' });
    });

    expect(await db.select({ id: assetEvidenceSources.id }).from(assetEvidenceSources)).toEqual([{ id: latest }]);
  });

  it('counts no loss when the observation it folds says what the one kept says', async () => {
    const folded = await upgradeFrom(async () => {
      const first = await checkFinding(443, at(1));
      const second = await checkFinding(8443, at(2));
      await observation(first, 443, at(3), { sourceFindingId: 'legacy-id' });
      await observation(second, 443, at(9), { sourceFindingId: 'legacy-id' });
      await db.update(assetEvidenceSources).set({ locationPort: 443 });
    });

    expect(folded).toEqual({ folded: 1, differing: 0 });
    expect(await db.select({ id: assetEvidenceSourceEvents.id }).from(assetEvidenceSourceEvents)).toEqual([]);
  });

  it('drops the control a folded observation alone asserted on its definition, and counts it', async () => {
    const [osh] = await db.select({ id: controlCapabilities.id }).from(controlCapabilities).where(eq(controlCapabilities.externalId, 'OSH'));
    let definitionId = '';
    const sourceValues = async () => (await db
      .select({ capabilityId: findingDefinitionMappings.capabilityId })
      .from(findingDefinitionMappings)
      .where(and(eq(findingDefinitionMappings.definitionId, definitionId), eq(findingDefinitionMappings.origin, 'source'))))
      .map(({ capabilityId }) => capabilityId);
    const folded = await upgradeFrom(async () => {
      const first = await checkFinding(443, at(1));
      const second = await checkFinding(8443, at(2));
      const carrier = await observation(first, 443, at(3), { sourceFindingId: 'legacy-id' });
      await observation(second, 443, at(9), { sourceFindingId: 'legacy-id' });
      await db.update(assetEvidenceSources).set({ locationPort: 443 });
      await db.insert(assetEvidenceSourceEffects).values({ id: uuidv7(), tenantId, assetEvidenceSourceId: carrier, capabilityId: osh.id });
      [{ definitionId }] = await db.select({ definitionId: assetEvidence.definitionId }).from(assetEvidence).where(eq(assetEvidence.id, first));
      expect(await sourceValues()).toEqual([osh.id]);
    });

    expect(folded).toEqual({ folded: 1, differing: 1 });
    expect((await db.select({ field: assetEvidenceSourceEvents.field, oldValue: assetEvidenceSourceEvents.oldValue, newValue: assetEvidenceSourceEvents.newValue }).from(assetEvidenceSourceEvents))
      .map(({ field, oldValue, newValue }) => ({ field, oldValue: decodeObservationJournalValue(oldValue), newValue }))).toEqual(merge === upgrade ? [] : [
      { field: 'effects', oldValue: { capabilityId: osh.id, techniqueExternalId: null, function: null, measures: false, reach: null }, newValue: null },
    ]);
    expect(await sourceValues()).toEqual([]);
    expect((await db.select({ change: findingDefinitionMappingChanges.change }).from(findingDefinitionMappingChanges)
      .where(and(eq(findingDefinitionMappingChanges.definitionId, definitionId), eq(findingDefinitionMappingChanges.capabilityId, osh.id)))
      .orderBy(asc(findingDefinitionMappingChanges.createdAt), asc(findingDefinitionMappingChanges.id)))
      .map(({ change }) => change)).toEqual(['added', 'fell']);
  });

  it('keeps a decision every merged finding carried', async () => {
    await upgradeFrom(async () => {
      for (const [port, day] of [[443, 1], [8443, 2]] as const) {
        const id = await checkFinding(port, at(day));
        await observation(id, port, at(3));
        await history(id, 'applicable', 'exposed', at(3));
        await history(id, 'dismissed', 'user', at(4), { dismissalType: 'false_positive', dismissalReasonCode: 'detection_error' });
      }
    });

    const [finding] = await findingsOn();
    expect([finding.currentState, finding.currentStateOrigin]).toEqual(['dismissed', 'user']);
    expect((await historyOf(finding.id)).map(({ origin: rowOrigin }) => rowOrigin)).not.toContain('reset');
  });

  it('hands a finding whose merged findings disagreed back to its sources: one applicable, one passed, one set aside', async () => {
    let survivor = '';
    let rowsBefore = 0;
    let observationIds: Array<string> = [];
    await upgradeFrom(async () => {
      survivor = await checkFinding(443, at(1));
      const passed = await checkFinding(8443, at(2));
      const setAside = await checkFinding(10443, at(3));
      observationIds = [
        await observation(survivor, 443, at(4)),
        await observation(passed, 8443, at(4), { exposed: false }),
        await observation(setAside, 10443, at(4)),
      ];
      await history(survivor, 'applicable', 'exposed', at(4));
      await history(passed, 'applicable', 'exposed', at(3));
      await history(passed, 'dismissed', 'not_exposed', at(4));
      await history(setAside, 'applicable', 'exposed', at(4));
      await history(setAside, 'dismissed', 'user', at(5), { dismissalType: 'risk_accepted' });
      rowsBefore = await countOf(assetEvidenceHistory, [survivor, passed, setAside]);
    });

    const [finding] = await findingsOn();
    const rows = await historyOf(survivor);
    expect(rows).toHaveLength(rowsBefore + 2);
    expect(rows.slice(-2).map(({ origin: rowOrigin, sourceId }) => [rowOrigin, sourceId])).toEqual([['reset', null], ['exposed', null]]);
    expect([finding.currentState, finding.currentStateOrigin]).toEqual(['applicable', 'exposed']);
    // Every row it carried before keeps the observation of the finding it came from.
    expect(new Set(rows.slice(0, -2).map(({ sourceId }) => sourceId))).toEqual(new Set(observationIds));
  });

  /** The reason of the line a merge hands a finding back with, its one observation stored as given. */
  const handedBackReason = async (stored: { reason: string, runId?: string, runName?: string }) => {
    let survivor = '';
    await upgradeFrom(async () => {
      survivor = await checkFinding(443, at(1));
      const setAside = await checkFinding(8443, at(2));
      await observation(survivor, 443, at(4), stored);
      await observation(setAside, 8443, at(4));
      await history(survivor, 'applicable', 'exposed', at(4));
      await history(setAside, 'dismissed', 'user', at(5), { dismissalType: 'risk_accepted' });
    });
    const [handedBack] = await db.select({ reason: assetEvidenceHistory.reason }).from(assetEvidenceHistory)
      .where(and(eq(assetEvidenceHistory.assetEvidenceId, survivor), eq(assetEvidenceHistory.origin, 'exposed')))
      .orderBy(desc(assetEvidenceHistory.stateChangedAt))
      .limit(1);
    return handedBack.reason;
  };

  // The upgrade ran before an observation named its run apart.
  it.skipIf(merge === upgrade)('words the line it hands a finding back with the run its observation names', async () => {
    expect(await handedBackReason({ reason: 'pay.example:443: TLS 1.3 not supported', runId: 'run-1', runName: 'Weekly TLS run' }))
      .toBe('pay.example:443: TLS 1.3 not supported in simulation Weekly TLS run');
  });

  it('hands a finding back with the reason alone when its observation names its run by identifier only, as one stored before runs had a name', async () => {
    expect(await handedBackReason({ reason: 'pay.example:443: TLS 1.3 not supported in simulation Weekly TLS run', runId: 'run-1' }))
      .toBe('pay.example:443: TLS 1.3 not supported in simulation Weekly TLS run');
  });

  it('hands a finding only people observed back to the state nobody decided on, never to one person\'s dismissal', async () => {
    const manual = (findingId: string, sourceFindingId: string) => db.insert(assetEvidenceSources).values({
      id: uuidv7(), tenantId, assetEvidenceId: findingId, origin: 'manual', source: 'manual', sourceFindingId, result: 'fail', observedAt: at(3),
    });
    await upgradeFrom(async () => {
      const added = await checkFinding(443, at(1));
      const dismissed = await checkFinding(8443, at(2));
      await manual(added, 'manual-1');
      await manual(dismissed, 'manual-2');
      await history(dismissed, 'dismissed', 'user', at(4), { dismissalType: 'risk_accepted' });
    });

    const [finding] = await findingsOn();
    // The upgrade ran before an open entry by hand held a finding; a merge now writes the entry's line after the handover.
    const entered = merge === upgrade ? [] : ['entered:applicable'];
    expect([finding.currentState, finding.currentStateOrigin]).toEqual(['applicable', merge === upgrade ? 'reset' : 'entered']);
    expect((await historyOf(finding.id)).map(({ origin: rowOrigin, state }) => `${rowOrigin}:${state}`)).toEqual(['user:dismissed', 'reset:applicable', ...entered]);
  });

  const handObservation = (findingId: string, status: 'open' | 'withdrawn', observedAt: Date) => db.insert(assetEvidenceSources).values({
    id: uuidv7(), tenantId, assetEvidenceId: findingId, origin: 'manual', source: 'manual', sourceFindingId: `manual-${findingId}`, status, observedAt, createdBy: userId,
  });

  it.skipIf(merge === upgrade)('holds a finding applicable after the merge while a person still says it is there, though the finding it absorbed was fixed', async () => {
    let survivor = '';
    await upgradeFrom(async () => {
      survivor = await checkFinding(443, at(1));
      const fixed = await checkFinding(8443, at(2));
      await handObservation(survivor, 'open', at(3));
      await db.insert(assetEvidenceHistory).values({ id: uuidv7(), tenantId, assetEvidenceId: survivor, state: 'applicable', origin: 'entered', stateChangedAt: at(3), observedAt: at(3), changedByUserId: userId });
      await observation(fixed, 8443, at(4), { status: 'fixed', exposed: false });
      await history(fixed, 'applicable', 'exposed', at(2));
      await history(fixed, 'dismissed', 'not_exposed', at(4));
    });

    const [finding] = await findingsOn();
    expect([finding.id, finding.currentState, finding.currentStateOrigin]).toEqual([survivor, 'applicable', 'entered']);
    expect((await historyOf(survivor)).slice(-2).map(({ origin: rowOrigin, state }) => `${rowOrigin}:${state}`)).toEqual(['reset:dismissed', 'entered:applicable']);
  });

  it.skipIf(merge === upgrade)('retires a finding nothing observes once handed back, its entry by hand closed', async () => {
    let survivor = '';
    await upgradeFrom(async () => {
      survivor = await checkFinding(443, at(1));
      const decided = await checkFinding(8443, at(2));
      await handObservation(survivor, 'withdrawn', at(4));
      await history(survivor, 'applicable', 'exposed', at(2));
      await history(survivor, 'dismissed', 'no_longer_reported', at(4));
      await handObservation(decided, 'withdrawn', at(3));
      await history(decided, 'dismissed', 'user', at(3), { dismissalType: 'risk_accepted' });
    });

    const [finding] = await findingsOn();
    expect([finding.id, finding.currentState, finding.currentStateOrigin]).toEqual([survivor, 'dismissed', 'no_longer_reported']);
    expect((await historyOf(survivor)).slice(-2).map(({ origin: rowOrigin, state }) => `${rowOrigin}:${state}`)).toEqual(['reset:applicable', 'no_longer_reported:dismissed']);
  });

  it('counts a reappearance on the finding it happened to, never on another merged finding exposed in between', async () => {
    await upgradeFrom(async () => {
      const first = await checkFinding(443, at(1));
      const second = await checkFinding(8443, at(2));
      await observation(first, 443, at(1));
      await observation(second, 8443, at(3));
      await history(first, 'applicable', 'exposed', at(1));
      await history(first, 'dismissed', 'not_exposed', at(2));
      await history(second, 'applicable', 'exposed', at(3));
      await history(second, 'dismissed', 'not_exposed', at(4));
      await history(first, 'applicable', 'exposed', at(5));
    });

    const [finding] = await findingsOn();
    expect(finding.reappearanceCount).toBe(1);
  });

  it('marks the merged finding with the markings of every finding merged into it', async () => {
    await upgradeFrom(async () => {
      await checkFinding(443, at(1), { markingRefs: ['tlp:amber'] });
      await checkFinding(8443, at(2), { markingRefs: ['tlp:red', 'tlp:amber'] });
    });

    const [finding] = await findingsOn();
    expect([...finding.markingRefs].sort()).toEqual(['tlp:amber', 'tlp:red']);
  });

  it('points every record naming a merged finding at the finding it merged into', async () => {
    const [technique] = await db.select({ id: mitreTechniques.id }).from(mitreTechniques).limit(2);
    let survivor = '';
    await upgradeFrom(async () => {
      survivor = await checkFinding(443, at(1));
      const merged = await checkFinding(8443, at(2));
      const cveId = uuidv7();
      await db.insert(cve).values({ id: cveId, tenantId, cveId: 'CVE-2026-0001' });
      await db.insert(findingScoreHistory).values([
        { id: uuidv7(), tenantId, assetEvidenceId: survivor, score: 40, changedAt: at(3) },
        { id: uuidv7(), tenantId, assetEvidenceId: merged, score: 70, changedAt: at(3) },
      ]);
      await db.insert(entryOpenings).values({ tenantId, assetEvidenceId: merged, supportingAssetId: assetId, mitreTechniqueId: technique.id, cveId, opening: 0.5, threat: 0.5 });
      await db.insert(assetTechniqueScores).values({ tenantId, supportingAssetId: assetId, mitreTechniqueId: technique.id, score: 70, assetEvidenceId: merged });
    });

    expect((await db.select({ id: findingScoreHistory.assetEvidenceId }).from(findingScoreHistory)).map(({ id }) => id)).toEqual([survivor, survivor]);
    expect((await db.select({ id: entryOpenings.assetEvidenceId }).from(entryOpenings)).map(({ id }) => id)).toEqual([survivor]);
    expect((await db.select({ id: assetTechniqueScores.assetEvidenceId }).from(assetTechniqueScores)).map(({ id }) => id)).toEqual([survivor]);
  });

  it('merges within a tenant, and refuses to merge a finding into one of another tenant', async () => {
    const other = await createTenantWithAdmin(services);
    const otherAsset = await asset(other.origin);
    let ours: Array<string> = [];
    let theirs: Array<string> = [];
    await upgradeFrom(async () => {
      ours = [await checkFinding(443, at(1)), await checkFinding(8443, at(2))];
      theirs = [
        await checkFinding(443, at(1), { supportingAssetId: otherAsset, tenantId: other.tenantId }),
        await checkFinding(8443, at(2), { supportingAssetId: otherAsset, tenantId: other.tenantId }),
      ];
    });

    expect((await findingsOn()).map(({ id }) => id)).toEqual([ours[0]]);
    expect((await findingsOn(otherAsset)).map(({ id }) => id)).toEqual([theirs[0]]);
    const anotherOfOurs = await asset();
    const lone = await checkFinding(443, at(3), { supportingAssetId: anotherOfOurs });
    await expect(mergeFindings(db, [lone], [theirs[0]], { actor: MERGED_BY })).rejects.toThrow();
    expect((await findingsOn(anotherOfOurs)).map(({ id }) => id)).toEqual([lone]);
  });
});

describe('a merge of findings filed under another definition', () => {
  let tenantId: string;
  let origin: EventOrigin;

  const asset = async (assetOrigin: EventOrigin = origin) => {
    const id = uuidv7();
    await services.withOrigin(assetOrigin).supportingAssets.createSupportingAsset({
      id, name: `Host ${id.slice(-6)}`, description: null, ownerId: null, exposure: 'internet_facing', categoryId: 'host',
    });
    return id;
  };

  const finding = async (supportingAssetId: string, kind: 'no_tls13' | 'no_hybrid_key_exchange', createdAt: Date, options: { tenantId?: string, markingRefs?: Array<string> } = {}) => {
    const id = uuidv7();
    const findingTenantId = options.tenantId ?? tenantId;
    await db.insert(assetEvidence).values(await withDefinition({
      id, tenantId: findingTenantId, supportingAssetId, misconfigurationCheck: 'tls-pqc', misconfigurationKind: kind, misconfigurationPort: 443, createdAt, markingRefs: options.markingRefs ?? [],
    }));
    await db.insert(assetEvidenceSources).values({
      id: uuidv7(), tenantId: findingTenantId, assetEvidenceId: id, sourceFindingId: `oaev-asset:tls-pqc:${kind}:443`, source: 'openaev',
      result: 'fail', isExposed: true, observedAt: createdAt, firstSeenAt: createdAt, lastSeenAt: createdAt, evaluatedAt: createdAt,
    });
    await db.insert(assetEvidenceVerdicts).values({ id: uuidv7(), tenantId: findingTenantId, assetEvidenceId: id, isExposed: true, observedAt: createdAt, recordedAt: createdAt });
    await db.insert(assetEvidenceHistory).values({ id: uuidv7(), tenantId: findingTenantId, assetEvidenceId: id, state: 'applicable', origin: 'exposed', stateChangedAt: createdAt, observedAt: createdAt });
    const [{ definitionId }] = await db.select({ definitionId: assetEvidence.definitionId }).from(assetEvidence).where(eq(assetEvidence.id, id));
    return { id, definitionId };
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    ({ tenantId, origin } = await createTenantWithAdmin(services));
  });

  it('merges the findings of an asset under two definitions into the oldest, filed under the definition given', async () => {
    const assetId = await asset();
    const older = await finding(assetId, 'no_tls13', at(1), { markingRefs: ['tlp:amber'] });
    const newer = await finding(assetId, 'no_hybrid_key_exchange', at(2), { markingRefs: ['tlp:red'] });
    const ids = [older.id, newer.id];
    const before = await Promise.all([assetEvidenceSources, assetEvidenceVerdicts, assetEvidenceHistory].map(async (table) =>
      (await db.select({ value: count() }).from(table).where(inArray(table.assetEvidenceId, ids)))[0].value));

    await db.transaction(async (tx) => mergeFindings(tx, [newer.id], [older.id], { definitionId: newer.definitionId, actor: MERGED_BY }));

    const after = await Promise.all([assetEvidenceSources, assetEvidenceVerdicts, assetEvidenceHistory].map(async (table) =>
      (await db.select({ value: count() }).from(table).where(eq(table.assetEvidenceId, older.id)))[0].value));
    const findings = await db.select({ id: assetEvidence.id, definitionId: assetEvidence.definitionId, markingRefs: assetEvidence.markingRefs })
      .from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));
    expect(findings.map(({ id, definitionId, markingRefs }) => [id, definitionId, [...markingRefs].sort()])).toEqual([[older.id, newer.definitionId, ['tlp:amber', 'tlp:red']]]);
    expect(after).toEqual(before);
    const marks = await db.select({ sourceId: assetEvidenceHistory.assetEvidenceSourceId }).from(assetEvidenceHistory).where(eq(assetEvidenceHistory.assetEvidenceId, older.id));
    expect(new Set(marks.map(({ sourceId }) => sourceId)).size).toBe(2);
  });

  it('refuses to merge a finding into one of another tenant, or an older finding into a newer one, and leaves both', async () => {
    const other = await createTenantWithAdmin(services);
    const ours = await finding(await asset(), 'no_tls13', at(2));
    const theirs = await finding(await asset(other.origin), 'no_hybrid_key_exchange', at(1), { tenantId: other.tenantId });
    const sameAsset = await finding((await db.select({ id: assetEvidence.supportingAssetId }).from(assetEvidence).where(eq(assetEvidence.id, ours.id)))[0].id, 'no_hybrid_key_exchange', at(3));

    await expect(mergeFindings(db, [ours.id], [theirs.id], { definitionId: theirs.definitionId, actor: MERGED_BY })).rejects.toThrow();
    await expect(mergeFindings(db, [ours.id], [theirs.id], { definitionId: ours.definitionId, actor: MERGED_BY })).rejects.toThrow();
    await expect(mergeFindings(db, [ours.id], [sameAsset.id], { definitionId: ours.definitionId, actor: MERGED_BY })).rejects.toThrow();
    expect((await db.select({ id: assetEvidence.id }).from(assetEvidence).where(inArray(assetEvidence.id, [ours.id, theirs.id, sameAsset.id]))).length).toBe(3);
  });
});

describe('a port or a scenario reported after the upgrade', () => {
  let openaev: { origin: EventOrigin, id: string };
  let assetId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    const serviceAccountId = uuidv7();
    await services.withOrigin(setup.origin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(setup.origin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    const origin: EventOrigin = { type: 'connector', serviceAccountId, tenantId: setup.tenantId };
    openaev = { origin, id: (await services.withOrigin(origin).integrationSettings.getConnectorId('openaev'))! };
    const assetIds = await services.withOrigin(origin).supportingAssets.bulkUpsertAssets([{
      name: 'web-01', exposure: 'internet_facing', categoryId: 'host', connectorId: openaev.id, source: 'openaev',
      sourceAssetId: 'oaev-asset', criticality: 'high', firstSeenAt: new Date(), lastSeenAt: new Date(),
      properties: { family: 'machine', hostname: 'web-01.corp.example' },
    }]);
    assetId = assetIds.get('oaev-asset')!;
  });

  const findingsAndObservations = async () => {
    const findings = await db.select({ id: assetEvidence.id }).from(assetEvidence).where(eq(assetEvidence.supportingAssetId, assetId));
    const observations = await db.select({ findingId: assetEvidenceSources.assetEvidenceId }).from(assetEvidenceSources)
      .where(and(inArray(assetEvidenceSources.assetEvidenceId, findings.map(({ id }) => id))));
    return { findings: findings.length, observations: observations.length };
  };

  it('adds a second port as an observation of the finding the first port made', async () => {
    const check = (port: number, observedAt: Date) => tlsPqcMessage({
      id: `oaev-asset:tls-pqc:no_tls13:${port}`, assetId, observedAt, scope: `tls-pqc:oaev-asset:${port}`, kind: 'no_tls13', port, failed: true,
    });
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [check(443, at(1))]);
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [check(8443, at(2))]);

    expect(await findingsAndObservations()).toEqual({ findings: 1, observations: 2 });
  });

  it('adds a second scenario as an observation of the finding the first scenario made, in one batch as in two', async () => {
    const test = (scenario: string, observedAt: Date) => techniqueMessage({
      id: `oaev-asset:T1003:prevention:EDR:${scenario}`, assetId, observedAt, technique: 'T1003', tested: 'prevent', family: 'EDR', scenario,
    });
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [test('scenario-a', at(1))]);
    await fileObservations(services.withOrigin(openaev.origin), openaev.id, [test('scenario-b', at(2)), test('scenario-c', at(2))]);

    expect(await findingsAndObservations()).toEqual({ findings: 1, observations: 3 });
  });
});

describe('a merge of assets one connector moved an id between', () => {
  const CVE_ID = 'CVE-2026-95101';
  let tenantId: string;
  let adminOrigin: EventOrigin;
  let openaev: { origin: EventOrigin, id: string };
  let survivorId: string;
  let duplicateId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    ({ tenantId, origin: adminOrigin } = await createTenantWithAdmin(services));
    const serviceAccountId = uuidv7();
    await services.withOrigin(adminOrigin).serviceAccounts.createServiceAccount({ id: serviceAccountId, name: 'openaev bot' });
    await services.withOrigin(adminOrigin).integrationSettings.configureIntegration('openaev', serviceAccountId);
    const origin: EventOrigin = { type: 'connector', serviceAccountId, tenantId };
    openaev = { origin, id: (await services.withOrigin(origin).integrationSettings.getConnectorId('openaev'))! };
    await db.insert(cve).values({ id: uuidv7(), tenantId, cveId: CVE_ID });
    // Two assets of one host the next dedupe merges: OpenAEV's, and a copy XTM One pushed.
    survivorId = (await services.withOrigin(origin).supportingAssets.bulkUpsertAssets([{
      sourceAssetId: 'oaev-dmz', categoryId: 'host', connectorId: openaev.id, source: 'openaev', name: 'air-dmz.dev.example', properties: { family: 'machine', hostname: 'air-dmz.dev.example', platform: 'linux' },
    }])).get('oaev-dmz')!;
    duplicateId = await pushedCopy('dmz-1');
  });

  const pushedCopy = async (sourceAssetId: string) => {
    const id = uuidv7();
    await services.withOrigin(adminOrigin).supportingAssets.createSupportingAsset({ id, name: 'air-dmz.dev.example', categoryId: 'host', exposure: 'unknown' });
    await db.insert(supportingAssetSources).values({
      id: uuidv7(), supportingAssetId: id, tenantId, connectorId: null, origin: 'xtm_one', sourceAssetId: `xtm_one:${sourceAssetId}`,
      reportedName: 'air-dmz.dev.example', reportedCategoryId: 'host', reportedExposure: 'unknown', reportedCriticality: 'unknown',
    });
    await services.withOrigin(adminOrigin).supportingAssets.upsertPushedAssets([{ sourceAssetId, categoryId: 'host', name: 'air-dmz.dev.example', properties: { hostname: 'air-dmz.dev.example' } }]);
    return id;
  };

  const send = (assetId: string, observedAt: Date, fixed = false) =>
    fileObservations(services.withOrigin(openaev.origin), openaev.id, [cveMessage({ id: 'vuln-1', assetId, observedAt, cve: CVE_ID, fixed })]);

  const say = (id: string, assetId: string, observedAt: Date, status: 'open' | 'fixed' | 'withdrawn' | 'not_reported') =>
    fileObservations(services.withOrigin(openaev.origin), openaev.id, [{ ...cveMessage({ id, assetId, observedAt, cve: CVE_ID }), status }]);

  /** One id held on three assets, which no message can leave: each observation is sent under an id of its own, then given `vuln-1`. */
  const oneIdOnThreeAssets = async (thirdId: string, said: Record<'survivor' | 'duplicate' | 'third', Array<[Date, 'open' | 'fixed' | 'withdrawn' | 'not_reported']>>) => {
    // A merge moves a manual value of each duplicate the survivor lacks, so two duplicates both naming the host by hand collide.
    await db.delete(supportingAssetManualValues).where(eq(supportingAssetManualValues.supportingAssetId, thirdId));
    for (const [holder, assetId] of [['survivor', survivorId], ['duplicate', duplicateId], ['third', thirdId]] as const) {
      for (const [observedAt, status] of said[holder]) {
        await say(holder, assetId, observedAt, status);
      }
    }
    await db.update(assetEvidenceSources).set({ sourceFindingId: 'vuln-1' }).where(inArray(assetEvidenceSources.sourceFindingId, ['survivor', 'duplicate', 'third']));
  };

  const findingOn = async (supportingAssetId: string) => {
    const [finding] = await db.select({ currentState: assetEvidence.currentState, currentStateOrigin: assetEvidence.currentStateOrigin })
      .from(assetEvidence).where(eq(assetEvidence.supportingAssetId, supportingAssetId));
    return finding;
  };

  const observationsOfTheId = () => db.select({ status: assetEvidenceSources.status, observedAt: assetEvidenceSources.observedAt })
    .from(assetEvidenceSources).where(eq(assetEvidenceSources.sourceFindingId, 'vuln-1'));

  it.each([
    ['open', at(2)],
    ['fixed', at(3)],
  ])('keeps the %s report the source last sent over the closing its move left, though the closing is dated later', async (status, lastReport) => {
    await send(duplicateId, at(1));
    await send(survivorId, at(2));
    if (status === 'fixed') {
      await send(survivorId, at(3), true);
    }
    const reported = await findingOn(survivorId);
    expect((await observationsOfTheId()).map((row) => row.status).toSorted()).toEqual([status, 'not_reported'].toSorted());

    await services.withOrigin(adminOrigin).supportingAssets.dedupeTenantAssets({ dryRun: false });

    expect(await observationsOfTheId()).toEqual([{ status, observedAt: lastReport }]);
    expect(await findingOn(survivorId)).toEqual(reported);
  });

  it('keeps of three a withdrawal later than a report over a closing of silence later than both', async () => {
    const thirdId = await pushedCopy('dmz-2');
    await oneIdOnThreeAssets(thirdId, {
      survivor: [[at(1), 'open']],
      duplicate: [[at(1), 'open'], [at(2), 'withdrawn']],
      third: [[at(1), 'open'], [at(3), 'not_reported']],
    });
    const withdrawn = await findingOn(duplicateId);
    expect(withdrawn).not.toEqual(await findingOn(survivorId));

    await services.withOrigin(adminOrigin).supportingAssets.dedupeTenantAssets({ dryRun: false });

    expect(await observationsOfTheId()).toEqual([{ status: 'withdrawn', observedAt: at(2) }]);
    expect(await findingOn(survivorId)).toEqual(withdrawn);
  });

  it('keeps of two reports and a closing of silence later than both the later report', async () => {
    const thirdId = await pushedCopy('dmz-2');
    await oneIdOnThreeAssets(thirdId, {
      survivor: [[at(1), 'open']],
      duplicate: [[at(1), 'open'], [at(2), 'fixed']],
      third: [[at(1), 'open'], [at(3), 'not_reported']],
    });
    const fixed = await findingOn(duplicateId);
    expect(fixed).not.toEqual(await findingOn(survivorId));

    await services.withOrigin(adminOrigin).supportingAssets.dedupeTenantAssets({ dryRun: false });

    expect(await observationsOfTheId()).toEqual([{ status: 'fixed', observedAt: at(2) }]);
    expect(await findingOn(survivorId)).toEqual(fixed);
  });
});
