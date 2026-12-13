import { and, eq } from 'drizzle-orm';
import { cve } from '../../modules/cve/schema';
import { mitreTechniques } from '../../modules/mitre-attack/schema';
import { assetEvidence, supportingAssetSources } from '../../modules/supporting-assets/schema';
import { ACME_EXPECTATION_FINDING_SPECS } from '../data/acme-expectation-findings';
import { ACME_FINDING_SPECS } from '../data/acme-findings';
import {
  assetFindingId,
  IntegrationSetting_AcmeMicrosoftGraph,
  IntegrationSetting_AcmeOpenaev,
  Tenant_Acme,
  User_Admin,
  User_Alice,
} from '../data/ids';
import { seededDefenderMessages, seededTechniqueTestMessages } from '../findings-sources';
import { registerPlatformSeed } from '../platform-seed-registry';

const daysAgo = (now: Date, days: number): Date => new Date(now.getTime() - days * 86_400_000);

/**
 * When the vulnerability scanner last spoke about a finding it reported.
 *
 * A scanner re-reports an open flaw on every sync without changing its state, so the date a finding
 * was last seen is the last sync and never the day its state last moved. The two are separate
 * readings, and a seed giving them one value makes every finding read as seen exactly once.
 */
const LAST_SYNC_DAYS_AGO = 1;

const DEFENDER_STATEMENT_REASON = 'No longer reported by Microsoft Defender';

const acmeJobOrigin = (jobKind: 'microsoft-graph-sync' | 'openaev-findings-sync') => ({ type: 'job', tenantId: Tenant_Acme, jobKind, interactive: false } as const);
const acmeAdminOrigin = { type: 'client', userId: User_Admin, tenantId: Tenant_Acme } as const;

/** One dated write of the replay; of two at one instant, the lower `order` runs first. */
interface Step {
  at: Date,
  order: number,
  run: () => Promise<unknown>,
}

/**
 * The findings of the sources as they reported them over the past year, replayed through the
 * supporting assets service in the order they happened, each write dated as received then: Microsoft
 * Defender walking its devices, OpenAEV's technique tests, a person's findings and decisions.
 */
registerPlatformSeed('asset-findings', async ({ db, services, now }) => {
  const lastWalkAt = daysAgo(now, LAST_SYNC_DAYS_AGO);
  const defender = services.withOrigin(acmeJobOrigin('microsoft-graph-sync')).supportingAssets;
  const openaev = services.withOrigin(acmeJobOrigin('openaev-findings-sync')).supportingAssets;
  const person = services.withOrigin(acmeAdminOrigin).supportingAssets;

  // The ids the assets and techniques carry at their source, which the observation ids are built from.
  const sourceAssetIdOf = new Map((await db.select({
    connectorId: supportingAssetSources.connectorId,
    supportingAssetId: supportingAssetSources.supportingAssetId,
    sourceAssetId: supportingAssetSources.sourceAssetId,
  }).from(supportingAssetSources).where(eq(supportingAssetSources.tenantId, Tenant_Acme)))
    .toSorted((a, b) => (a.sourceAssetId < b.sourceAssetId ? 1 : -1))
    .map((row) => [`${row.connectorId}:${row.supportingAssetId}`, row.sourceAssetId]));
  const publishedCveOf = new Map((await db.select({ id: cve.id, cveId: cve.cveId }).from(cve).where(eq(cve.tenantId, Tenant_Acme)))
    .map((row) => [row.id, row.cveId]));
  const techniqueOf = new Map((await db.select({ id: mitreTechniques.id, externalId: mitreTechniques.externalId, name: mitreTechniques.name }).from(mitreTechniques))
    .map((row) => [row.id, { externalId: row.externalId, name: row.name }]));
  const required = <T>(value: T | undefined, what: string): T => {
    if (value === undefined) {
      throw new Error(`[platform-seed] ${what} is not seeded`);
    }
    return value;
  };
  const findingOf = async (supportingAssetId: string, cveRowId: string): Promise<string> => {
    const [row] = await db.select({ id: assetEvidence.id }).from(assetEvidence)
      .where(and(eq(assetEvidence.supportingAssetId, supportingAssetId), eq(assetEvidence.cveId, cveRowId)));
    return required(row?.id, `The finding of CVE row ${cveRowId} on asset ${supportingAssetId}`);
  };

  const steps: Array<Step> = [];

  // Defender walks a device whenever one of its CVEs appears, goes or comes back, and once more on
  // the last sync: each walk lists every CVE still open there, and its statement closes the rest.
  const reported = ACME_FINDING_SPECS.filter((spec) => spec.source === 'connector').map((spec) => {
    const createdAt = daysAgo(now, spec.createdDaysAgo);
    const goneAt = spec.dismissal !== undefined && spec.dismissal.decision === undefined
      ? daysAgo(now, spec.createdDaysAgo - spec.dismissal.daysAfterCreation)
      : undefined;
    const backAt = goneAt !== undefined && spec.reopenedDaysAfterDismissal !== undefined && spec.dismissal !== undefined
      ? daysAgo(now, spec.createdDaysAgo - spec.dismissal.daysAfterCreation - spec.reopenedDaysAfterDismissal)
      : undefined;
    return { spec, createdAt, goneAt, backAt };
  });
  const listedAt = (finding: (typeof reported)[number], at: Date) => finding.createdAt <= at
    && (finding.goneAt === undefined || at < finding.goneAt || (finding.backAt !== undefined && finding.backAt <= at));
  for (const [assetId, findings] of Map.groupBy(reported, ({ spec }) => spec.assetId)) {
    const deviceId = sourceAssetIdOf.get(`${IntegrationSetting_AcmeMicrosoftGraph}:${assetId}`) ?? assetId;
    const walks = new Set([lastWalkAt, ...findings.flatMap(({ createdAt, goneAt, backAt }) => [createdAt, goneAt, backAt])]
      .flatMap((at) => (at === undefined ? [] : [at.getTime()])));
    for (const time of walks) {
      const at = new Date(time);
      const messages = seededDefenderMessages({
        observedAt: at,
        findings: findings.filter((finding) => listedAt(finding, at))
          .map(({ spec }) => ({ assetId, deviceId, cve: required(publishedCveOf.get(spec.cveRowId), `CVE row ${spec.cveRowId}`) })),
      });
      steps.push({ at, order: 0, run: async () => {
        await defender.applyObservations(IntegrationSetting_AcmeMicrosoftGraph, messages, { at });
        await defender.applyStatement({
          connectorId: IntegrationSetting_AcmeMicrosoftGraph,
          pairs: [{ supportingAssetId: assetId, scope: '' }],
          asOf: at,
          reason: DEFENDER_STATEMENT_REASON,
        }, { at });
      } });
    }
  }

  ACME_FINDING_SPECS.forEach((spec, index) => {
    const createdAt = daysAgo(now, spec.createdDaysAgo);
    const decision = spec.dismissal?.decision;
    if (spec.source === 'user') {
      steps.push({ at: createdAt, order: 1, run: () => person.createEvidence({
        id: assetFindingId(index),
        supportingAssetId: spec.assetId,
        cve: { rowId: spec.cveRowId },
        userId: User_Alice,
        changedByUserId: User_Alice,
      }, { at: createdAt }) });
    }
    if (spec.dismissal !== undefined && decision === undefined && spec.source === 'user') {
      throw new Error('[platform-seed] A finding a person filed is set aside by a decision only');
    }
    if (spec.dismissal !== undefined && decision !== undefined) {
      const at = daysAgo(now, spec.createdDaysAgo - spec.dismissal.daysAfterCreation);
      steps.push({ at, order: 2, run: async () => person.dismissEvidence({
        evidenceId: spec.source === 'user' ? assetFindingId(index) : await findingOf(spec.assetId, spec.cveRowId),
        dismissalType: decision.type,
        reasonCode: decision.reasonCode,
        reason: decision.reason,
        changedByUserId: User_Alice,
      }, { at }) });
    }
  });

  // A test OpenAEV ran keeps its verdict until a later run passes it; the last sync reads it again.
  for (const spec of ACME_EXPECTATION_FINDING_SPECS) {
    const createdAt = daysAgo(now, spec.createdDaysAgo);
    const verdict = (observedAt: Date, failed: boolean) => seededTechniqueTestMessages([{
      openaevAssetId: sourceAssetIdOf.get(`${IntegrationSetting_AcmeOpenaev}:${spec.assetId}`) ?? spec.assetId,
      assetId: spec.assetId,
      observedAt,
      technique: required(techniqueOf.get(spec.techniqueId), `Technique ${spec.techniqueId}`),
      expectationType: spec.expectationType,
      securityPlatformType: spec.securityPlatformType,
      failed,
      scenario: { id: spec.sourceScenarioId, name: spec.sourceScenarioName },
      simulationId: spec.sourceSimulationId,
      injectId: spec.sourceInjectId,
    }]);
    const send = (at: Date, observedAt: Date, failed: boolean) => {
      const messages = verdict(observedAt, failed);
      steps.push({ at, order: 0, run: () => openaev.applyObservations(IntegrationSetting_AcmeOpenaev, messages, { at }) });
    };
    send(createdAt, createdAt, true);
    if (spec.dismissalDaysAfterCreation === undefined) {
      send(lastWalkAt, createdAt, true);
    } else {
      const passedAt = daysAgo(now, spec.createdDaysAgo - spec.dismissalDaysAfterCreation);
      send(passedAt, passedAt, false);
    }
  }

  for (const step of steps.toSorted((a, b) => a.at.getTime() - b.at.getTime() || a.order - b.order)) {
    await step.run();
  }
});
