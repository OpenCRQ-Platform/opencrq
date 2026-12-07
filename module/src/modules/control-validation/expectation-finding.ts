import type { EffectiveEdge } from '../controls/capability/effective-coverage';
import type { MeasuredValidityPolicy, MeasuredVerdict } from '../finding-score/engine';
import type { EvidenceState, ExpectationType } from '../supporting-assets/constants';
import type { PlatformFamilyControl } from './engine';
import { compareCodePoints } from '@app/utils';
import { isFreshMeasurement, resolveMeasuredResult } from '../finding-score/engine';
import { EXPECTATION_TYPE_TO_FUNCTION } from './constants';
import { indexPlatformControls, indexScoredEdges, resolveCellTechniqueId } from './engine';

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

/** The spoken results of one family and expectation type on the technique, across the estate. */
export interface ExpectationFleetTally {
  expectationType: ExpectationType,
  securityPlatformType: string | null,
  held: number,
  total: number,
}

export interface ExpectationFindingInput {
  finding: {
    evidenceId: string,
    mitreTechniqueId: string,
    parentTechniqueId: string | null,
  },
  /** The finding's own row among them. */
  expectations: ReadonlyArray<TestExpectationRow>,
  fleet: ReadonlyArray<ExpectationFleetTally>,
  edges: ReadonlyArray<EffectiveEdge>,
  platformControls: ReadonlyArray<PlatformFamilyControl>,
  capabilities: ReadonlyArray<{ id: string, externalId: string, name: string }>,
  otherAffectedAssetCount: number,
}

export interface TestExpectation {
  evidenceId: string,
  expectationType: ExpectationType,
  securityPlatformType: string | null,
  current: boolean,
  /** The latest verdict on this asset, none while no test has spoken. */
  result: { verdict: MeasuredVerdict, measuredAt: Date | null } | null,
  /** None where nothing of this family and type ever spoke on the technique. */
  estate: { held: number, total: number } | null,
}

/**
 * What the finding's result does to a control its family implements, as the validation engine reads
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
  /** Every control the finding's family implements, the ones it votes on first; empty when the family maps to none. */
  controls: Array<ExpectationControl>,
  otherAffectedAssetCount: number,
}

const EXPECTATION_ORDER: Record<ExpectationType, number> = { prevention: 0, detection: 1 };

const byExpectationThenFamily = (a: TestExpectation, b: TestExpectation): number =>
  EXPECTATION_ORDER[a.expectationType] - EXPECTATION_ORDER[b.expectationType]
  || compareCodePoints(a.securityPlatformType ?? '', b.securityPlatformType ?? '');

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
  const tallyOf = (row: TestExpectationRow) => input.fleet.find((tally) =>
    tally.expectationType === row.expectationType && tally.securityPlatformType === row.securityPlatformType);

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
  const platformType = own?.securityPlatformType ?? null;
  const capabilityIds = own === undefined || platformType === null
    ? []
    : indexPlatformControls(input.platformControls).get(platformType) ?? [];
  const scoredEdges = indexScoredEdges(input.edges);
  const capabilityById = new Map(input.capabilities.map((capability) => [capability.id, capability]));

  const controls = own === undefined ? [] : [...new Set(capabilityIds)].flatMap((capabilityId): Array<ExpectationControl> => {
    const capability = capabilityById.get(capabilityId);
    if (capability === undefined) {
      return [];
    }
    const covered = resolveCellTechniqueId(scoredEdges, capabilityId, input.finding, EXPECTATION_TYPE_TO_FUNCTION[own.expectationType]) !== null;
    return [{ capabilityId, externalId: capability.externalId, name: capability.name, effect: effectOf(own, covered, context) }];
  }).toSorted((a, b) => Number(a.effect === 'not_covered') - Number(b.effect === 'not_covered')
    || compareCodePoints(a.externalId, b.externalId));

  return { expectations, controls, otherAffectedAssetCount: input.otherAffectedAssetCount };
};
