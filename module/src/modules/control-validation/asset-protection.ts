import type { CoverageBucket, StrengthRung } from '../controls/capability/constants';
import type { EffectiveEdge } from '../controls/capability/effective-coverage';
import type { PostureSource } from '../controls/capability/scope-posture';
import type { MeasuredValidityPolicy } from '../finding-score/engine';
import type { TechniqueTestRecord, TechniqueTestScope, TestTally } from '../finding-score/service';
import type { AssetCategory, ExpectationType, MisconfigurationKind } from '../supporting-assets/constants';
import type { AssetResultLineType, ControlResult } from './constants';
import type { DefinitionControl, ValidationEvidenceRow } from './engine';
import { CAPABILITY_FUNCTIONS } from '../controls/capability/constants';
import { DEFAULT_COVERAGE_BUCKET, DEFAULT_STRENGTH_RUNG } from '../controls/capability/scope-posture';
import { isFreshMeasurement, resolveMeasuredResult } from '../finding-score/engine';
import { TLS_PQC_CHECK_KINDS, TLS_PQC_CHECK_NAMES, UNCLASSIFIED_ASSET_CATEGORY } from '../supporting-assets/constants';
import { EXPECTATION_TYPE_TO_FUNCTION } from './constants';
import { indexDefinitionControls, indexScoredEdges, resolveCellTechniqueId } from './engine';

export interface ProtectionTechnique {
  id: string,
  externalId: string,
  name: string | null,
  parentTechniqueId: string | null,
}

export interface ProtectionPosture {
  capabilityId: string,
  strengthRung: StrengthRung,
  coverageBucket: CoverageBucket,
  strengthSource: PostureSource,
  coverageSource: PostureSource,
  tenantStrengthRung: StrengthRung | null,
  tenantCoverageBucket: CoverageBucket | null,
}

export interface AssetProtectionInput {
  categoryId: AssetCategory,
  /** The techniques of the asset's category plus those of its applicable findings. */
  assetTechniqueIds: ReadonlyArray<string>,
  /** Every technique an asset technique or a row names, with its parent. */
  techniques: ReadonlyMap<string, ProtectionTechnique>,
  edges: ReadonlyArray<EffectiveEdge>,
  protectedFamilies: ReadonlyArray<{ capabilityId: string, categoryId: string }>,
  definitionControls: ReadonlyArray<DefinitionControl>,
  /** The controls a technique result can vote for. */
  votableIds: ReadonlySet<string>,
  /** Resolved on the risk scope being read; a control absent here was never declared anywhere. */
  postures: ReadonlyArray<ProtectionPosture>,
  capabilities: ReadonlyArray<{ id: string, externalId: string, name: string }>,
  /** This asset's results. */
  rows: ReadonlyArray<ValidationEvidenceRow & { evidenceId: string }>,
  /** The fresh results of the scope's estate on the techniques above, this asset's included. */
  fleet: FleetFolds,
  /**
   * This asset's checks of a test that reports a pass, each under a control or layer the mapping
   * decides it by, with the run that decides it; only those a fresh result decides.
   */
  checks: ReadonlyArray<AssetCheckResult>,
  /** This asset's defects, findings no run reports passed, under each control or layer the mapping decides them by. */
  defects: ReadonlyArray<AssetDefect>,
  /** The connectors reporting each finding above, by their source slug. */
  evidenceSources: ReadonlyMap<string, ReadonlyArray<string>>,
  /** Controls derived even when nothing would list them, read as untested when nothing speaks for them here. */
  requiredIds?: ReadonlySet<string>,
}

export interface AssetCheckResult {
  capabilityId: string,
  evidenceId: string,
  /** The check's name, as its definition reads it. */
  name: string,
  isExposed: boolean,
  observedAt: Date,
}

export interface AssetDefect {
  capabilityId: string,
  evidenceId: string,
  /** Null for a defect whose definition files no misconfiguration kind, a vulnerability's. */
  kind: MisconfigurationKind | null,
  changedAt: Date,
}

/** One kind of result counting for or against a control on the asset, as its drawer lists them. */
export interface AssetResultLine {
  type: AssetResultLineType,
  /** The defect's kind; null for a check and for the simulated attacks. */
  misconfigurationKind: MisconfigurationKind | null,
  /** The check's name; null for a defect and for the simulated attacks. */
  checkName: string | null,
  /** Ports where the check failed, attacks let through, or defects. */
  failing: number,
  /** Null for a defect, which no run reports passed. */
  passed: number | null,
  lastResultAt: Date | null,
  sources: Array<string>,
}

export interface FleetPair {
  definitionId: string,
  platformTypeKey: string,
  expectationType: ExpectationType,
}

/** The fresh results of one definition, family and expectation type on one technique. */
export interface FleetTally extends FleetPair {
  techniqueId: string,
  held: number,
  total: number,
  lastRunAt: Date | null,
}

/** How many assets were tested on one technique by exactly these definitions, families and expectation types. */
export interface FleetCoverage {
  techniqueId: string,
  pairs: Array<FleetPair>,
  assetCount: number,
}

/**
 * The fleet folded at the two grains that keep what every control reads of it: tallies add up across
 * pairs, and an asset counts once for a control whichever of its pairs the control counts.
 */
export interface FleetFolds {
  tallies: ReadonlyArray<FleetTally>,
  coverage: ReadonlyArray<FleetCoverage>,
}

/** `onAsset` false: a technique outside the asset's own, listed because the control was tested on it here. */
export interface ProtectingTechnique extends TechniqueTestRecord {
  onAsset: boolean,
}

export interface ProtectingControl extends ProtectionPosture {
  externalId: string,
  name: string,
  /** Neither the tenant nor the scope declared it; the posture fields then hold the undeclared default. */
  assessed: boolean,
  /** Always true on an unclassified asset, which no family gate applies to. */
  protectsAssetCategory: boolean,
  /** The mapping can make a technique result vote for it. */
  testable: boolean,
  /** How many of the asset's own techniques it stands on. */
  assetTechniqueCount: number,
  /** Null when no fresh result on this asset speaks for it. */
  testedHere: TechniqueTestScope | null,
  standsOn: Array<ProtectingTechnique>,
  /** Failed when a defect, a failed check or an attack let through counts, passed when results count and none failed. */
  result: ControlResult,
  /** The checks passed out of those run, null when no check counts. */
  compliance: TestTally | null,
  defectCount: number,
  lastResultAt: Date | null,
  /** The connectors the counting results come from, by their source slug. */
  sources: Array<string>,
  results: Array<AssetResultLine>,
  /** The findings behind every counting result. */
  findingIds: Array<string>,
}

const emptyReading = (): TechniqueTestScope => ({ prevention: null, detection: null, lastRunAt: null });

const recordRuns = (
  reading: TechniqueTestScope,
  { expectationType, held, total, lastRunAt }: { expectationType: ExpectationType, held: number, total: number, lastRunAt: Date | null },
): void => {
  const side = expectationType === 'prevention' ? 'prevention' : 'detection';
  const tally = reading[side] ?? { held: 0, total: 0 };
  reading[side] = { held: tally.held + held, total: tally.total + total };
  if (lastRunAt !== null && (reading.lastRunAt === null || lastRunAt.getTime() > reading.lastRunAt.getTime())) {
    reading.lastRunAt = lastRunAt;
  }
};

const groupByTechnique = <T extends { techniqueId: string }>(entries: ReadonlyArray<T>): Map<string, Array<T>> => {
  const grouped = new Map<string, Array<T>>();
  for (const entry of entries) {
    grouped.set(entry.techniqueId, [...grouped.get(entry.techniqueId) ?? [], entry]);
  }
  return grouped;
};

const sumTallies = (tallies: ReadonlyArray<TestTally | null>): TestTally | null => {
  const present = tallies.filter((tally): tally is TestTally => tally !== null);
  return present.length === 0 ? null : {
    held: present.reduce((sum, tally) => sum + tally.held, 0),
    total: present.reduce((sum, tally) => sum + tally.total, 0),
  };
};

const isTested = (scope: TechniqueTestScope): boolean => scope.prevention !== null || scope.detection !== null;

/** What was tested here first, then what was tested elsewhere, so a reader meets the evidence before the silence. */
const readingRank = (technique: ProtectingTechnique): number => {
  if (isTested(technique.here)) {
    return 0;
  }
  return isTested(technique.fleet) ? 1 : 2;
};

const byReadingThenId = (a: ProtectingTechnique, b: ProtectingTechnique): number =>
  readingRank(a) - readingRank(b) || a.externalId.localeCompare(b.externalId);

/**
 * No control is linked to an asset, so the list is derived the way the finding's controls are: a
 * control protecting the asset's category that stands, through the tenant's effective coverage and
 * the parent fallback, on one of the asset's techniques. A control protecting another category is
 * kept only when a fresh result on this asset speaks for it, since a measurement is a fact about the
 * asset whatever the category table says.
 *
 * Every reading counts only what the validation engine attributes to the control: a fresh
 * connector verdict, of a definition the mapping makes vote for it, on a technique it covers for the
 * expectation's function, so the tally a row shows is always the sum of the readings its drawer lists.
 */
export const deriveAssetProtection = (
  input: AssetProtectionInput,
  context: { policy: MeasuredValidityPolicy, now: Date },
): Array<ProtectingControl> => {
  const scoredEdges = indexScoredEdges(input.edges);
  const capabilitiesByDefinition = indexDefinitionControls(input.definitionControls);
  const votesFor = (definitionId: string, capabilityId: string): boolean => (capabilitiesByDefinition.get(definitionId) ?? []).includes(capabilityId);
  const assetTechniqueIds = new Set(input.assetTechniqueIds);

  const techniqueRow = (techniqueId: string) =>
    ({ mitreTechniqueId: techniqueId, parentTechniqueId: input.techniques.get(techniqueId)?.parentTechniqueId ?? null });
  const coversOn = (capabilityId: string, techniqueId: string): boolean =>
    CAPABILITY_FUNCTIONS.some((fn) => resolveCellTechniqueId(scoredEdges, capabilityId, techniqueRow(techniqueId), fn) !== null);

  const tallies = groupByTechnique(input.fleet.tallies);
  const coverage = groupByTechnique(input.fleet.coverage);
  const pairKey = (pair: FleetPair): string => `${pair.definitionId}:${pair.platformTypeKey}:${pair.expectationType}`;
  /** The rule the loop below applies to this asset's rows, on the fleet's folds. */
  const fleetOf = (capabilityId: string, techniqueId: string): TechniqueTestScope & { assetCount: number } => {
    const onCell = (pair: FleetPair): boolean =>
      resolveCellTechniqueId(scoredEdges, capabilityId, techniqueRow(techniqueId), EXPECTATION_TYPE_TO_FUNCTION[pair.expectationType]) !== null;
    const counted = (tallies.get(techniqueId) ?? []).filter((tally) => votesFor(tally.definitionId, capabilityId) && onCell(tally));
    const reading = emptyReading();
    for (const tally of counted) {
      recordRuns(reading, tally);
    }
    const countedPairs = new Set(counted.map(pairKey));
    const assetCount = (coverage.get(techniqueId) ?? [])
      .filter((group) => group.pairs.some((pair) => countedPairs.has(pairKey(pair))))
      .reduce((sum, group) => sum + group.assetCount, 0);
    return { ...reading, assetCount };
  };

  // One reading per (control, technique), the technique being the row's own rather than the cell it
  // lands in: a sub-technique result stays under the sub-technique, so nothing counts twice.
  const readings = new Map<string, TechniqueTestScope>();
  const readingOf = (capabilityId: string, techniqueId: string): TechniqueTestScope => {
    const key = `${capabilityId}:${techniqueId}`;
    const reading = readings.get(key) ?? emptyReading();
    readings.set(key, reading);
    return reading;
  };
  const testedHereTechniques = new Map<string, Set<string>>();
  const countedRows = new Map<string, Array<string>>();

  for (const row of input.rows) {
    const measured = resolveMeasuredResult(row);
    if (measured === null || !isFreshMeasurement(measured, context.policy, context.now) || row.securityPlatformType === null) {
      continue;
    }
    const fn = EXPECTATION_TYPE_TO_FUNCTION[row.expectationType];
    const held = measured.verdict === 'held';
    for (const capabilityId of capabilitiesByDefinition.get(row.definitionId) ?? []) {
      if (resolveCellTechniqueId(scoredEdges, capabilityId, row, fn) === null) {
        continue;
      }
      recordRuns(readingOf(capabilityId, row.mitreTechniqueId), {
        expectationType: row.expectationType,
        held: held ? 1 : 0,
        total: 1,
        lastRunAt: measured.measuredAt,
      });
      const tested = testedHereTechniques.get(capabilityId) ?? new Set<string>();
      tested.add(row.mitreTechniqueId);
      testedHereTechniques.set(capabilityId, tested);
      countedRows.set(capabilityId, [...countedRows.get(capabilityId) ?? [], row.evidenceId]);
    }
  }

  const checksByCapability = Map.groupBy(input.checks, (check) => check.capabilityId);
  const defectsByCapability = Map.groupBy(input.defects, (defect) => defect.capabilityId);
  const sourcesOf = (evidenceIds: ReadonlyArray<string>): Array<string> =>
    [...new Set(evidenceIds.flatMap((evidenceId) => input.evidenceSources.get(evidenceId) ?? []))];

  const postureByCapability = new Map(input.postures.map((posture) => [posture.capabilityId, posture]));
  const protectingIds = new Set(input.protectedFamilies
    .filter((pair) => pair.categoryId === input.categoryId)
    .map((pair) => pair.capabilityId));
  const standingIds = new Set(input.edges.map((edge) => edge.capabilityId));

  return input.capabilities.flatMap((capability): Array<ProtectingControl> => {
    const checks = checksByCapability.get(capability.id) ?? [];
    const defects = defectsByCapability.get(capability.id) ?? [];
    const readHere = checks.length > 0 || defects.length > 0;
    const required = input.requiredIds?.has(capability.id) === true;
    if (!required && !standingIds.has(capability.id) && !testedHereTechniques.has(capability.id) && !readHere) {
      return [];
    }
    const protectsAssetCategory = input.categoryId === UNCLASSIFIED_ASSET_CATEGORY || protectingIds.has(capability.id);
    const assetTechniques = input.assetTechniqueIds.filter((techniqueId) => coversOn(capability.id, techniqueId));
    const offAsset = [...testedHereTechniques.get(capability.id) ?? []].filter((techniqueId) => !assetTechniqueIds.has(techniqueId));
    const standsOn = [...assetTechniques, ...offAsset].map((techniqueId): ProtectingTechnique => {
      const technique = input.techniques.get(techniqueId);
      return {
        mitreTechniqueId: techniqueId,
        externalId: technique?.externalId ?? techniqueId,
        name: technique?.name ?? null,
        onAsset: assetTechniqueIds.has(techniqueId),
        here: readingOf(capability.id, techniqueId),
        fleet: fleetOf(capability.id, techniqueId),
      };
    }).sort(byReadingThenId);

    const tested = standsOn.filter((technique) => isTested(technique.here));
    const listed = required || readHere || (protectsAssetCategory ? assetTechniques.length > 0 : tested.length > 0);
    if (!listed) {
      return [];
    }

    const posture = postureByCapability.get(capability.id);
    const lastRuns = tested.flatMap((technique) => (technique.here.lastRunAt === null ? [] : [technique.here.lastRunAt.getTime()]));
    const testedHere: TechniqueTestScope | null = tested.length === 0 ? null : {
      prevention: sumTallies(tested.map((technique) => technique.here.prevention)),
      detection: sumTallies(tested.map((technique) => technique.here.detection)),
      lastRunAt: lastRuns.length === 0 ? null : new Date(Math.max(...lastRuns)),
    };
    const attackRows = countedRows.get(capability.id) ?? [];
    const results = [
      ...checkLines(checks, sourcesOf),
      ...(testedHere === null ? [] : [attacksLine(testedHere, sourcesOf(attackRows))]),
      ...defectLines(defects, sourcesOf),
    ];
    const resultDates = results.flatMap((line) => (line.lastResultAt === null ? [] : [line.lastResultAt.getTime()]));
    return [{
      capabilityId: capability.id,
      externalId: capability.externalId,
      name: capability.name,
      strengthRung: posture?.strengthRung ?? DEFAULT_STRENGTH_RUNG,
      coverageBucket: posture?.coverageBucket ?? DEFAULT_COVERAGE_BUCKET,
      strengthSource: posture?.strengthSource ?? 'tenant',
      coverageSource: posture?.coverageSource ?? 'tenant',
      tenantStrengthRung: posture?.tenantStrengthRung ?? null,
      tenantCoverageBucket: posture?.tenantCoverageBucket ?? null,
      assessed: posture !== undefined && (posture.tenantStrengthRung !== null
        || posture.tenantCoverageBucket !== null
        || posture.strengthSource === 'scope'
        || posture.coverageSource === 'scope'),
      protectsAssetCategory,
      testable: input.votableIds.has(capability.id),
      assetTechniqueCount: assetTechniques.length,
      testedHere,
      standsOn,
      result: resultOf(results),
      compliance: checks.length === 0 ? null : { held: checks.filter((check) => !check.isExposed).length, total: checks.length },
      defectCount: defects.length,
      lastResultAt: resultDates.length === 0 ? null : new Date(Math.max(...resultDates)),
      sources: [...new Set(results.flatMap((line) => line.sources))],
      results,
      findingIds: [...new Set([...checks.map((check) => check.evidenceId), ...attackRows, ...defects.map((defect) => defect.evidenceId)])],
    }];
  }).sort((a, b) => a.externalId.localeCompare(b.externalId));
};

const latestOf = (dates: ReadonlyArray<Date>): Date | null =>
  (dates.length === 0 ? null : new Date(Math.max(...dates.map((date) => date.getTime()))));

/** One line per check, its observations folded, the `tls-pqc` ones in the order their test runs them. */
const checkLines = (
  checks: ReadonlyArray<AssetCheckResult>,
  sourcesOf: (evidenceIds: ReadonlyArray<string>) => Array<string>,
): Array<AssetResultLine> => [...Map.groupBy(checks, (check) => check.name)]
  .sort(([a], [b]) => checkOrder(a) - checkOrder(b) || a.localeCompare(b))
  .map(([name, ports]) => ({
    type: 'check',
    misconfigurationKind: null,
    checkName: name,
    failing: ports.filter((port) => port.isExposed).length,
    passed: ports.filter((port) => !port.isExposed).length,
    lastResultAt: latestOf(ports.map((port) => port.observedAt)),
    sources: sourcesOf(ports.map((port) => port.evidenceId)),
  }));

const TLS_PQC_CHECK_ORDER = TLS_PQC_CHECK_KINDS.map((kind) => TLS_PQC_CHECK_NAMES[kind]);

const checkOrder = (name: string): number => {
  const order = TLS_PQC_CHECK_ORDER.indexOf(name);
  return order === -1 ? TLS_PQC_CHECK_ORDER.length : order;
};

const attacksLine = (testedHere: TechniqueTestScope, sources: Array<string>): AssetResultLine => {
  const tallies = [testedHere.prevention, testedHere.detection].filter((tally): tally is TestTally => tally !== null);
  const held = tallies.reduce((sum, tally) => sum + tally.held, 0);
  return {
    type: 'simulated-attacks',
    misconfigurationKind: null,
    checkName: null,
    failing: tallies.reduce((sum, tally) => sum + tally.total, 0) - held,
    passed: held,
    lastResultAt: testedHere.lastRunAt,
    sources,
  };
};

const defectLines = (
  defects: ReadonlyArray<AssetDefect>,
  sourcesOf: (evidenceIds: ReadonlyArray<string>) => Array<string>,
): Array<AssetResultLine> => [...Map.groupBy(defects, (defect) => defect.kind)]
  .sort(([a], [b]) => (a ?? '').localeCompare(b ?? ''))
  .map(([kind, found]) => ({
    type: 'defect',
    misconfigurationKind: kind,
    checkName: null,
    failing: found.length,
    passed: null,
    lastResultAt: latestOf(found.map((defect) => defect.changedAt)),
    sources: sourcesOf(found.map((defect) => defect.evidenceId)),
  }));

const resultOf = (results: ReadonlyArray<AssetResultLine>): ControlResult => {
  if (results.length === 0) {
    return 'untested';
  }
  return results.some((line) => line.failing > 0) ? 'failed' : 'passed';
};
