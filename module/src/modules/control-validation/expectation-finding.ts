import type { EffectiveEdge } from '../controls/capability/effective-coverage';
import type { MeasuredValidityPolicy, MeasuredVerdict } from '../finding-score/engine';
import type { EvidenceState, ExpectationType } from '../supporting-assets/constants';
import type { DefinitionControl } from './engine';
import { compareCodePoints } from '@app/utils';
import { isFreshMeasurement, resolveMeasuredResult } from '../finding-score/engine';
import { EXPECTATION_TYPE_VALUES } from '../supporting-assets/constants';
import { EXPECTATION_TYPE_TO_FUNCTION } from './constants';
import { indexDefinitionControls, indexScoredEdges, resolveCellTechniqueId } from './engine';

/** One expectation result of a test, as the finding row stores it. */
export interface TestExpectationRow {
  evidenceId: string,
  expectationType: ExpectationType,
  securityPlatformType: string | null,
  evaluatedAt: Date | null,
  /** The latest logged verdict as the state it argues for; null while no test has spoken. */
  runVerdict: EvidenceState | null,
  runAt: Date | null,
}

/** The spoken results of one expectation type on the technique across the estate, every security platform's. */
export interface ExpectationFleetTally {
  expectationType: ExpectationType,
  held: number,
  total: number,
}

export interface ExpectationFindingInput {
  finding: {
    evidenceId: string,
    definitionId: string,
    mitreTechniqueId: string,
    parentTechniqueId: string | null,
    /** Its open observations report both a pass and a fail, one per scenario that tested it. */
    resultsDisagree: boolean,
  },
  /** The finding's own row among them. */
  expectations: ReadonlyArray<TestExpectationRow>,
  fleet: ReadonlyArray<ExpectationFleetTally>,
  edges: ReadonlyArray<EffectiveEdge>,
  definitionControls: ReadonlyArray<DefinitionControl>,
  capabilities: ReadonlyArray<{ id: string, externalId: string, name: string }>,
}

export interface TestExpectation {
  evidenceId: string,
  expectationType: ExpectationType,
  securityPlatformType: string | null,
  current: boolean,
  /** The latest verdict on this asset, none while no test has spoken. */
  result: { verdict: MeasuredVerdict, measuredAt: Date | null } | null,
  /** None where no result of this type ever spoke on the technique. */
  estate: { held: number, total: number } | null,
}

/**
 * What the finding's result does to a control its definition votes for, as the validation engine reads
 * it: only a fresh verdict, on a technique the control covers for the expectation's function, votes.
 */
export const EXPECTATION_EFFECTS = ['lowers', 'upholds', 'expired', 'untested', 'not_covered'] as const;
export type ExpectationEffect = typeof EXPECTATION_EFFECTS[number];

export interface ExpectationControl {
  capabilityId: string,
  externalId: string,
  name: string,
  effect: ExpectationEffect,
}

export interface ExpectationFindingReading {
  expectations: Array<TestExpectation>,
  /** The current row's result is then one scenario's, which the finding's state does not follow. */
  resultsDisagree: boolean,
  /** Every control the finding's definition votes for, the ones whose cell it reaches first; empty when it votes for none. */
  controls: Array<ExpectationControl>,
}

const EXPECTATION_ORDER: Record<ExpectationType, number> = { prevention: 0, detection: 1 };

const byExpectationThenFamily = (a: TestExpectation, b: TestExpectation): number =>
  EXPECTATION_ORDER[a.expectationType] - EXPECTATION_ORDER[b.expectationType]
  || compareCodePoints(a.securityPlatformType ?? '', b.securityPlatformType ?? '');

const byVoteThenCatalogue = (a: ExpectationControl, b: ExpectationControl): number =>
  Number(a.effect === 'not_covered') - Number(b.effect === 'not_covered') || compareCodePoints(a.externalId, b.externalId);

const effectOf = (
  row: TestExpectationRow,
  covered: boolean,
  context: { policy: MeasuredValidityPolicy, now: Date },
): ExpectationEffect => {
  if (!covered) {
    return 'not_covered';
  }
  const measured = resolveMeasuredResult(row);
  if (measured === null) {
    return 'untested';
  }
  if (!isFreshMeasurement(measured, context.policy, context.now)) {
    return 'expired';
  }
  return measured.verdict === 'got_through' ? 'lowers' : 'upholds';
};

export const readExpectationFinding = (
  input: ExpectationFindingInput,
  context: { policy: MeasuredValidityPolicy, now: Date },
): ExpectationFindingReading => {
  const tallyOf = (row: TestExpectationRow) => input.fleet.find((tally) => tally.expectationType === row.expectationType);

  const expectations = input.expectations.map((row): TestExpectation => {
    const measured = resolveMeasuredResult(row);
    const tally = tallyOf(row);
    return {
      evidenceId: row.evidenceId,
      expectationType: row.expectationType,
      securityPlatformType: row.securityPlatformType,
      current: row.evidenceId === input.finding.evidenceId,
      result: measured === null ? null : { verdict: measured.verdict, measuredAt: measured.measuredAt },
      estate: tally === undefined || tally.total === 0 ? null : { held: tally.held, total: tally.total },
    };
  }).toSorted(byExpectationThenFamily);

  const own = input.expectations.find((row) => row.evidenceId === input.finding.evidenceId);
  const capabilityIds = own === undefined || own.securityPlatformType === null
    ? []
    : indexDefinitionControls(input.definitionControls).get(input.finding.definitionId) ?? [];
  const scoredEdges = indexScoredEdges(input.edges);
  const capabilityById = new Map(input.capabilities.map((capability) => [capability.id, capability]));

  const controls = own === undefined ? [] : [...new Set(capabilityIds)].flatMap((capabilityId): Array<ExpectationControl> => {
    const capability = capabilityById.get(capabilityId);
    if (capability === undefined) {
      return [];
    }
    const covered = resolveCellTechniqueId(scoredEdges, capabilityId, input.finding, EXPECTATION_TYPE_TO_FUNCTION[own.expectationType]) !== null;
    return [{ capabilityId, externalId: capability.externalId, name: capability.name, effect: effectOf(own, covered, context) }];
  }).toSorted(byVoteThenCatalogue);

  return { expectations, resultsDisagree: input.finding.resultsDisagree, controls };
};

/** A result of the test a finding belongs to, beside that finding. */
export interface SiblingExpectationRow extends Omit<TestExpectationRow, 'securityPlatformType'> {
  findingId: string,
}

export interface TestExpectationResults {
  evidenceId: string,
  prevention: MeasuredVerdict | null,
  detection: MeasuredVerdict | null,
}

/**
 * Each finding's own result for its own expectation, and for the other the worst its test left on
 * the asset: one result that got through outweighs another that held.
 */
export const readTestExpectationResults = (rows: ReadonlyArray<SiblingExpectationRow>): Array<TestExpectationResults> =>
  [...Map.groupBy(rows, (row) => row.findingId)].map(([findingId, results]) => {
    const own = results.find((row) => row.evidenceId === findingId);
    const verdictOf = (expectationType: ExpectationType): MeasuredVerdict | null => {
      if (own?.expectationType === expectationType) {
        return resolveMeasuredResult(own)?.verdict ?? null;
      }
      const verdicts = results
        .filter((row) => row.expectationType === expectationType)
        .map((row) => resolveMeasuredResult(row)?.verdict ?? null);
      if (verdicts.includes('got_through')) {
        return 'got_through';
      }
      return verdicts.includes('held') ? 'held' : null;
    };
    return { evidenceId: findingId, prevention: verdictOf('prevention'), detection: verdictOf('detection') };
  });

/** The estate's reading of one expectation type on the technique, with what its rows name. */
export interface ExpectationEstateTally extends ExpectationFleetTally {
  securityPlatformTypes: Array<string>,
  lastTestAt: Date | null,
}

/** The estate's findings still missing the expectation from one security platform, by what their latest test said. */
export interface MissingExpectationPlatform {
  securityPlatformType: string | null,
  definitionId: string,
  findings: number,
  gotThrough: number,
  /** Those of `gotThrough` within the validity window, the ones the validation engine reads. */
  freshGotThrough: number,
}

export interface UniqueTechniqueFindingInput {
  technique: { mitreTechniqueId: string, parentTechniqueId: string | null },
  expectationType: ExpectationType,
  tallies: ReadonlyArray<ExpectationEstateTally>,
  missingAssets: ReadonlyArray<{ expectationType: ExpectationType, assetCount: number }>,
  /** The current expectation's missing findings. */
  platforms: ReadonlyArray<MissingExpectationPlatform>,
  edges: ReadonlyArray<EffectiveEdge>,
  definitionControls: ReadonlyArray<DefinitionControl>,
  capabilities: ReadonlyArray<{ id: string, externalId: string, name: string }>,
}

export interface EstateExpectation {
  expectationType: ExpectationType,
  current: boolean,
  /** None where no result of this type ever spoke on the technique. */
  estate: { held: number, total: number } | null,
  /** The assets its unique finding lists: none, and it has no unique finding. */
  missingAssetCount: number,
  securityPlatformTypes: Array<string>,
  lastTestAt: Date | null,
}

export interface UniqueTechniqueControl extends ExpectationControl {
  /** The security platforms of the missing findings that are read into it. */
  securityPlatformTypes: Array<string>,
}

export interface UniqueTechniqueFindingReading {
  /** Prevention then detection, both always. */
  expectations: Array<EstateExpectation>,
  /** The controls the missing findings' definitions vote for, the ones whose cell they reach first. */
  controls: Array<UniqueTechniqueControl>,
}

/**
 * What the missing findings do to a control, as `readExpectationFinding` reads a single one: a fresh
 * failure lowers its tested efficacy, an older one has expired.
 */
const missingEffectOf = (platforms: ReadonlyArray<MissingExpectationPlatform>, covered: boolean): ExpectationEffect => {
  if (!covered) {
    return 'not_covered';
  }
  if (platforms.some((platform) => platform.freshGotThrough > 0)) {
    return 'lowers';
  }
  return platforms.some((platform) => platform.gotThrough > 0) ? 'expired' : 'untested';
};

export const readUniqueTechniqueFinding = (input: UniqueTechniqueFindingInput): UniqueTechniqueFindingReading => {
  const expectations = EXPECTATION_TYPE_VALUES.map((expectationType): EstateExpectation => {
    const tally = input.tallies.find((entry) => entry.expectationType === expectationType);
    return {
      expectationType,
      current: expectationType === input.expectationType,
      estate: tally === undefined || tally.total === 0 ? null : { held: tally.held, total: tally.total },
      missingAssetCount: input.missingAssets.find((entry) => entry.expectationType === expectationType)?.assetCount ?? 0,
      securityPlatformTypes: tally?.securityPlatformTypes ?? [],
      lastTestAt: tally?.lastTestAt ?? null,
    };
  }).toSorted((a, b) => EXPECTATION_ORDER[a.expectationType] - EXPECTATION_ORDER[b.expectationType]);

  const controlsByDefinition = indexDefinitionControls(input.definitionControls);
  const scoredEdges = indexScoredEdges(input.edges);
  const capabilityById = new Map(input.capabilities.map((capability) => [capability.id, capability]));
  const platformsByCapability = new Map<string, Array<MissingExpectationPlatform>>();
  for (const platform of input.platforms) {
    const capabilityIds = platform.securityPlatformType === null ? [] : controlsByDefinition.get(platform.definitionId) ?? [];
    for (const capabilityId of new Set(capabilityIds)) {
      platformsByCapability.set(capabilityId, [...platformsByCapability.get(capabilityId) ?? [], platform]);
    }
  }
  const fn = EXPECTATION_TYPE_TO_FUNCTION[input.expectationType];
  const weighed = [...platformsByCapability].flatMap(([capabilityId, platforms]) => {
    const capability = capabilityById.get(capabilityId);
    if (capability === undefined) {
      return [];
    }
    const covered = resolveCellTechniqueId(scoredEdges, capabilityId, input.technique, fn) !== null;
    const control: UniqueTechniqueControl = {
      capabilityId,
      externalId: capability.externalId,
      name: capability.name,
      effect: missingEffectOf(platforms, covered),
      securityPlatformTypes: [...new Set(platforms.flatMap((platform) => (platform.securityPlatformType === null ? [] : [platform.securityPlatformType])))]
        .toSorted(compareCodePoints),
    };
    return [{ control, findings: platforms.reduce((sum, platform) => sum + platform.findings, 0) }];
  });
  // The control most of the missing findings count against leads, as the one the hero names.
  const controls = weighed
    .toSorted((a, b) => Number(a.control.effect === 'not_covered') - Number(b.control.effect === 'not_covered')
      || b.findings - a.findings
      || byVoteThenCatalogue(a.control, b.control))
    .map(({ control }) => control);

  return { expectations, controls };
};
