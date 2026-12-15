import { and, eq } from 'drizzle-orm';
import type { ObservationMessage } from '../../modules/supporting-assets/observation-message';
import { cve } from '../../modules/cve/schema';
import { mitreTechniques } from '../../modules/mitre-attack/schema';
import { assetEvidence, supportingAssetSources } from '../../modules/supporting-assets/schema';
import { ACME_EXPECTATION_FINDING_SPECS } from '../data/acme-expectation-findings';
import { ACME_FINDING_SPECS } from '../data/acme-findings';
import {
  assetFindingId,
  IntegrationSetting_AcmeMicrosoftGraph,
  IntegrationSetting_AcmeOpenaev,
  ServiceAccount_CveSyncAcme,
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

/** A connector's sync, played under the service account the seeded connector runs under. */
const acmeSyncOrigin = (jobKind: 'microsoft-graph-sync' | 'openaev-findings-sync') =>
  ({ type: 'connector', serviceAccountId: ServiceAccount_CveSyncAcme, tenantId: Tenant_Acme, job: { jobKind, interactive: false } } as const);
const acmeAdminOrigin = { type: 'client', userId: User_Admin, tenantId: Tenant_Acme } as const;

/** One dated write of the replay. Of two at one instant, the lower `order` runs first. */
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
  const defender = services.withOrigin(acmeSyncOrigin('microsoft-graph-sync')).supportingAssets;
  const openaev = services.withOrigin(acmeSyncOrigin('openaev-findings-sync')).supportingAssets;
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
  // What each source sends at one instant goes in one call, as one sync run sends it.
  const sent = new Map<string, { at: Date, connectorId: string, messages: Map<string, ObservationMessage>, walked: Set<string> }>();
  const send = (connectorId: string, at: Date, messages: ReadonlyArray<ObservationMessage>, walked: ReadonlyArray<string> = []) => {
    const key = `${connectorId}:${at.getTime()}`;
    const run = sent.get(key) ?? { at, connectorId, messages: new Map<string, ObservationMessage>(), walked: new Set<string>() };
    sent.set(key, run);
    for (const message of messages) {
      run.messages.set(message.id, message);
    }
    for (const assetId of walked) {
      run.walked.add(assetId);
    }
  };

  // Defender reports a CVE the day it appears and the day it comes back. It walks a device whole the
  // day one of its CVEs goes, and every device on the last sync: a walk lists every CVE still open
  // there, and its statement closes the rest.
  const reported = ACME_FINDING_SPECS.filter((spec) => spec.source === 'connector').map((spec) => {
    const createdAt = daysAgo(now, spec.createdDaysAgo);
    const goneAt = spec.dismissal !== undefined && spec.dismissal.decision === undefined
      ? daysAgo(now, spec.createdDaysAgo - spec.dismissal.daysAfterCreation)
      : undefined;
    const backAt = goneAt !== undefined && spec.reopenedDaysAfterDismissal !== undefined && spec.dismissal !== undefined
      ? daysAgo(now, spec.createdDaysAgo - spec.dismissal.daysAfterCreation - spec.reopenedDaysAfterDismissal)
      : undefined;
    const deviceId = sourceAssetIdOf.get(`${IntegrationSetting_AcmeMicrosoftGraph}:${spec.assetId}`) ?? spec.assetId;
    return { assetId: spec.assetId, deviceId, cve: required(publishedCveOf.get(spec.cveRowId), `CVE row ${spec.cveRowId}`), createdAt, goneAt, backAt };
  });
  const listedAt = (finding: (typeof reported)[number], at: Date) => finding.createdAt <= at
    && (finding.goneAt === undefined || at < finding.goneAt || (finding.backAt !== undefined && finding.backAt <= at));
  const walk = (at: Date, assetIds: ReadonlyArray<string>) => send(
    IntegrationSetting_AcmeMicrosoftGraph,
    at,
    seededDefenderMessages({ observedAt: at, findings: reported.filter((finding) => assetIds.includes(finding.assetId) && listedAt(finding, at)) }),
    assetIds,
  );
  for (const finding of reported) {
    for (const at of [finding.createdAt, finding.backAt]) {
      if (at !== undefined) {
        send(IntegrationSetting_AcmeMicrosoftGraph, at, seededDefenderMessages({ observedAt: at, findings: [finding] }));
      }
    }
    if (finding.goneAt !== undefined) {
      walk(finding.goneAt, [finding.assetId]);
    }
  }
  walk(lastWalkAt, [...new Set(reported.map((finding) => finding.assetId))]);

  ACME_FINDING_SPECS.forEach((spec, index) => {
    const createdAt = daysAgo(now, spec.createdDaysAgo);
    const decision = spec.dismissal?.decision;
    if (spec.source === 'user') {
      steps.push({ at: createdAt, order: 2, run: () => person.createEvidence({
        id: assetFindingId(index),
        supportingAssetId: spec.assetId,
        cve: { rowId: spec.cveRowId },
        userId: User_Alice,
      }, { at: createdAt }) });
    }
    if (spec.dismissal !== undefined && decision === undefined && spec.source === 'user') {
      throw new Error('[platform-seed] A finding a person filed is set aside by a decision only');
    }
    if (spec.dismissal !== undefined && decision !== undefined) {
      const at = daysAgo(now, spec.createdDaysAgo - spec.dismissal.daysAfterCreation);
      steps.push({ at, order: 3, run: async () => person.dismissEvidence({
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
      // OpenAEV names a simulation after the scenario it runs.
      simulation: { id: spec.sourceSimulationId, name: spec.sourceScenarioName },
      injectId: spec.sourceInjectId,
    }]);
    send(IntegrationSetting_AcmeOpenaev, createdAt, verdict(createdAt, true));
    if (spec.dismissalDaysAfterCreation === undefined) {
      send(IntegrationSetting_AcmeOpenaev, lastWalkAt, verdict(createdAt, true));
    } else {
      const passedAt = daysAgo(now, spec.createdDaysAgo - spec.dismissalDaysAfterCreation);
      send(IntegrationSetting_AcmeOpenaev, passedAt, verdict(passedAt, false));
    }
  }

  for (const { at, connectorId, messages, walked } of sent.values()) {
    const sender = connectorId === IntegrationSetting_AcmeOpenaev ? openaev : defender;
    steps.push({ at, order: 0, run: () => sender.applyObservations(connectorId, [...messages.values()], { at }) });
    if (walked.size > 0) {
      steps.push({ at, order: 1, run: () => sender.applyStatement({
        connectorId,
        pairs: [...walked].map((supportingAssetId) => ({ supportingAssetId, scope: '' })),
        asOf: at,
        reason: DEFENDER_STATEMENT_REASON,
      }, { at }) });
    }
  }

  for (const step of steps.toSorted((a, b) => a.at.getTime() - b.at.getTime() || a.order - b.order)) {
    await step.run();
  }
});
