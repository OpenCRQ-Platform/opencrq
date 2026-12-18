import type { ObservationMessage } from '@app/module';
import { defenceFamilyControls } from '@app/module';
import type { InjectExpectationOutput, OpenaevCveRawRow, RelatedFindingOutput } from './openaev-legacy-types';
import type { OpenaevLinker } from '../openaev-mapping-utils';
import type { InjectProcedure } from '../openaev-procedures';
import { expectationVerdicts } from '../openaev-procedures';
import { expectationObservationId, findingLink, isAttackTechniqueId, mapExpectationType, openaevCveMessage, techniqueTestLink, techniqueTestMessage } from '../openaev-mapping-utils';

const CVE_IDENTIFIER_PATTERN = /^CVE-\d{4}-\d{4,}$/i;
const CVE_IDENTIFIER_SEARCH_PATTERN = /\bCVE-\d{4}-\d{4,}\b/i;
const NOT_VULNERABLE_STATUS_PATTERN = /\bnot[\s_-]*vulnerable\b/i;

/**
 * The CVE identifier a `cve` or `vulnerability` finding names, normalised to uppercase.
 * `finding_type` is compared to the lowercase values the API serialises (`'cve'`,
 * `'vulnerability'`), not the Java constant names `searchFindings` filters on.
 *
 * Normalisation isn't cosmetic: `upsertCves` (`module/src/modules/cve/service.ts:140`) inserts
 * `cveId` verbatim, and `cve_tenantid_cveid_idx` is case-sensitive, so a lowercase value would
 * create a parallel `cve` row that `cve-nist`, `cve-cisa` and `cve-first` would never enrich.
 */
export const cveIdentifierOf = (finding: RelatedFindingOutput): string | null => {
  const type = finding.finding_type?.toLowerCase();
  const value = finding.finding_value?.trim();
  if (!value) {
    return null;
  }
  if (type === 'cve') {
    return CVE_IDENTIFIER_PATTERN.test(value) ? value.toUpperCase() : null;
  }
  if (type === 'vulnerability') {
    // `finding_value` is `name + " [" + status + "]"` (VulnerabilityOutputProcessor.toFindingValue),
    // and both halves are free text, so the flattened value cannot be split back apart with
    // certainty. Take everything before the FIRST `[` — the shortest name the value can carry — so
    // that no part of the status is ever read as a name: a CVE named in the status usually says the
    // opposite of an exposure ("Missing patch [CVE-2021-1234 not detected]"). The cost is a CVE
    // missed when the name hides it behind brackets of its own, which errs on the safe side.
    // The status is free text too, but `not vulnerable` is OpenAEV's own expectation-side verdict
    // for "no exposure"; any other status, unknown included, stays an exposure.
    const firstBracket = value.indexOf('[');
    const name = firstBracket === -1 ? value : value.slice(0, firstBracket);
    if (firstBracket !== -1 && NOT_VULNERABLE_STATUS_PATTERN.test(value.slice(firstBracket))) {
      return null;
    }
    const match = name.match(CVE_IDENTIFIER_SEARCH_PATTERN);
    return match ? match[0].toUpperCase() : null;
  }
  return null;
};

/**
 * Splits raw CVE rows into chunks of at most `assetsPerChunk` assets, an asset's rows never split
 * across two. One chunk is one write transaction, and two findings reporting the same (asset, CVE)
 * pair must reach the same `applyObservations` call: the finding's state is derived after each
 * call, so a split would write the state one of them argues for alone before the other arrives.
 */
export const chunkCveRowsByAsset = (
  rows: ReadonlyArray<OpenaevCveRawRow>,
  assetsPerChunk: number,
): Array<Array<OpenaevCveRawRow>> => {
  const byAsset = new Map<string, Array<OpenaevCveRawRow>>();
  for (const row of rows) {
    const bucket = byAsset.get(row.supportingAssetId);
    if (bucket) {
      bucket.push(row);
    } else {
      byAsset.set(row.supportingAssetId, [row]);
    }
  }
  const chunks: Array<Array<OpenaevCveRawRow>> = [];
  let current: Array<OpenaevCveRawRow> = [];
  let assetsInCurrent = 0;
  for (const assetRows of byAsset.values()) {
    if (assetsInCurrent === assetsPerChunk) {
      chunks.push(current);
      current = [];
      assetsInCurrent = 0;
    }
    current.push(...assetRows);
    assetsInCurrent++;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
};

/** Flattens CVE findings into one row per (CVE, asset) pair; findings with no CVE identifier are skipped. */
export const collectCveRawRows = (cveFindings: Array<RelatedFindingOutput>): Array<OpenaevCveRawRow> => {
  const rows: Array<OpenaevCveRawRow> = [];
  for (const finding of cveFindings) {
    const cveIdentifier = cveIdentifierOf(finding);
    if (!cveIdentifier) {
      continue;
    }
    for (const assetRef of finding.finding_assets) {
      rows.push({
        cveIdentifier,
        supportingAssetId: assetRef.asset_id,
        findingId: finding.finding_id,
        injectId: finding.finding_inject?.inject_id ?? null,
        simulationId: finding.finding_simulation?.exercise_id ?? null,
        simulationName: finding.finding_simulation?.exercise_name ?? null,
        findingUpdatedAt: finding.finding_updated_at ?? null,
      });
    }
  }
  return rows;
};

/**
 * Builds one message per (expectation × technique OpenCRQ holds × security platform type), on the
 * procedure its inject's contract names. Expectations with an unresolved asset, an inject with no cached attack patterns, or an
 * unrecognised expectation type are skipped. Techniques OpenCRQ does not hold (`techniqueNames`), or
 * whose id is no ATT&CK id, are reported via `onSkippedTechnique` and skipped. Each family's verdict
 * compares that family's best score against the expected score. The global expectation status only
 * gates finality (PENDING skips the expectation) and backs the fallback when the expected score is
 * null or the family has no scored results.
 */
export const buildExpectationMessages = (params: {
  relevant: Array<InjectExpectationOutput>,
  linkTo: OpenaevLinker,
  assetIdMap: Map<string, string>,
  exerciseInjects: ReadonlyMap<string, InjectProcedure>,
  techniqueNames: ReadonlyMap<string, string>,
  scenarioId: string,
  scenarioName: string | null,
  exerciseId: string,
  exerciseUpdatedAt: string | null,
  onSkippedTechnique?: (externalId: string) => void,
}): Array<ObservationMessage> => {
  const {
    relevant,
    linkTo,
    assetIdMap,
    exerciseInjects,
    techniqueNames,
    scenarioId,
    scenarioName,
    exerciseId,
    exerciseUpdatedAt,
    onSkippedTechnique,
  } = params;
  const messages: Array<ObservationMessage> = [];

  for (const exp of relevant) {
    const supportingAssetId = assetIdMap.get(exp.inject_expectation_asset!);
    if (!supportingAssetId) {
      continue;
    }
    const inject = exerciseInjects.get(exp.inject_expectation_inject!);
    const externalIds = inject?.techniques ?? [];
    if (inject === undefined || externalIds.length === 0) {
      continue;
    }
    const expectationType = mapExpectationType(exp.inject_expectation_type);
    if (!expectationType) {
      continue;
    }
    const verdicts = expectationVerdicts(exp);
    if (verdicts === null) {
      continue;
    }

    for (const externalId of externalIds) {
      const techniqueName = techniqueNames.get(externalId);
      if (techniqueName === undefined || !isAttackTechniqueId(externalId)) {
        onSkippedTechnique?.(externalId);
        continue;
      }
      for (const { securityPlatformType, isExposed } of verdicts) {
        const verb = expectationType === 'prevention'
          ? (isExposed ? 'Not prevented' : 'Prevented')
          : (isExposed ? 'Not detected' : 'Detected');
        const controls = defenceFamilyControls(securityPlatformType);
        for (const control of controls.length === 0 ? [null] : controls) {
          messages.push(techniqueTestMessage({
            id: expectationObservationId({
              openaevAssetId: exp.inject_expectation_asset!,
              techniqueExternalId: externalId,
              expectationType,
              securityPlatformType,
              scenarioId,
              control,
              procedure: inject.procedure,
            }),
            assetId: supportingAssetId,
            observedAt: exerciseUpdatedAt ? new Date(exerciseUpdatedAt) : new Date(),
            technique: { externalId, name: techniqueName },
            expectationType,
            control,
            procedure: inject.procedure,
            isExposed,
            scenarioId,
            scenarioName,
            link: techniqueTestLink(linkTo, { injectId: exp.inject_expectation_inject!, simulationId: exerciseId }),
            reason: `${verb} by ${securityPlatformType}`,
          }));
        }
      }
    }
  }

  return messages;
};

/**
 * Builds one message per raw CVE row whose CVE OpenCRQ holds (`heldCves`) on a resolved asset, keyed
 * and scoped by the id OpenAEV gives the asset, as on the snapshot path.
 */
export const buildCveMessages = (params: {
  rawCveRows: Array<OpenaevCveRawRow>,
  linkTo: OpenaevLinker,
  heldCves: ReadonlySet<string>,
  cveAssetIdMap: Map<string, string>,
}): Array<ObservationMessage> => {
  const { rawCveRows, linkTo, heldCves, cveAssetIdMap } = params;
  const messages: Array<ObservationMessage> = [];

  for (const row of rawCveRows) {
    if (!heldCves.has(row.cveIdentifier)) {
      continue;
    }
    const supportingAssetId = cveAssetIdMap.get(row.supportingAssetId);
    if (!supportingAssetId) {
      continue;
    }
    messages.push(openaevCveMessage({
      openaevAssetId: row.supportingAssetId,
      assetId: supportingAssetId,
      cve: row.cveIdentifier,
      observedAt: row.findingUpdatedAt ? new Date(row.findingUpdatedAt) : new Date(),
      link: findingLink(linkTo, row.findingId),
    }));
  }

  return messages;
};
