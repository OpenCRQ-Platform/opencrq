import { COVERAGE_BUCKETS, STRENGTH_RUNGS } from '@app/module/client';
import type { AssetResultLineType, ControlResult, CoverageBucket, FindingDefinitionKind, StrengthRung } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import { computeSoloEffectiveness } from '../controls/capability/utils/capability-effectiveness';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type ProtectingControl = RouterOutputs['supportingAssets']['getProtectingControls']['controls'][number];
export type ProtectingTechnique = ProtectingControl['standsOn'][number];
type TestScope = ProtectingTechnique['here'];

export type ProtectingControlRow = ProtectingControl & { id: string };

/** Three cells: the four rungs and the four buckets map onto none to all filled. */
export const strengthCellsFilled = (rung: StrengthRung): number => STRENGTH_RUNGS.indexOf(rung);

export const coverageCellsFilled = (bucket: CoverageBucket): number => COVERAGE_BUCKETS.indexOf(bucket);

/** A control nobody assessed has no effectiveness to rank on. */
const byProtection = (score: (control: ProtectingControl) => number) => (a: ProtectingControl, b: ProtectingControl): number => {
  if (a.assessed !== b.assessed) {
    return a.assessed ? -1 : 1;
  }
  return (a.assessed ? score(b) - score(a) : 0)
    || b.assetTechniqueCount - a.assetTechniqueCount
    || a.externalId.localeCompare(b.externalId);
};

export const splitProtectingControls = (
  controls: ReadonlyArray<ProtectingControl>,
): {
  protecting: Array<ProtectingControlRow>,
  testedOutside: Array<ProtectingControlRow>,
} => {
  const score = (control: ProtectingControl): number => computeSoloEffectiveness(control).score;
  const rows = controls.map((control) => ({ ...control, id: control.capabilityId })).toSorted(byProtection(score));
  return {
    protecting: rows.filter((row) => row.protectsAssetCategory),
    testedOutside: rows.filter((row) => !row.protectsAssetCategory),
  };
};

export type Tally = NonNullable<TestScope['prevention']>;
export type Verdicts = Pick<TestScope, 'prevention' | 'detection'>;

export const isTestedScope = (scope: Verdicts): boolean => scope.prevention !== null || scope.detection !== null;

export const tallyLetThrough = (tally: Tally): boolean => tally.held < tally.total;

export const testedTechniqueIds = (control: ProtectingControl): Array<string> =>
  control.standsOn.filter((technique) => isTestedScope(technique.here)).map((technique) => technique.externalId);

const sumTallies = (tallies: ReadonlyArray<Tally | null>): Tally | null => {
  const present = tallies.filter((tally): tally is Tally => tally !== null);
  return present.length === 0
    ? null
    : present.reduce((sum, tally) => ({ held: sum.held + tally.held, total: sum.total + tally.total }));
};

export const fleetTotal = (control: ProtectingControl): { verdicts: Verdicts, techniqueCount: number } => {
  const tested = control.standsOn.filter((technique) => isTestedScope(technique.fleet));
  return {
    verdicts: {
      prevention: sumTallies(tested.map((technique) => technique.fleet.prevention)),
      detection: sumTallies(tested.map((technique) => technique.fleet.detection)),
    },
    techniqueCount: tested.length,
  };
};

export type ResultLine = ProtectingControl['results'][number];

/** The type a result line's findings take on the findings lists: a defect is a misconfiguration, a check a compliance check, an attack an attack simulation. */
export const resultLineFindingType = (type: AssetResultLineType): Extract<FindingDefinitionKind, 'compliance_check' | 'attack_simulation' | 'misconfiguration'> => {
  switch (type) {
    case 'defect': return 'misconfiguration';
    case 'check': return 'compliance_check';
    case 'simulated-attacks': return 'attack_simulation';
    default: return type satisfies never;
  }
};

export interface ProtectedByFilter {
  result?: ControlResult,
  /** A connector's source slug. */
  source?: string,
}

export const matchesProtectedByFilter = (control: ProtectingControl, { result, source }: ProtectedByFilter): boolean =>
  (result === undefined || control.result === result) && (source === undefined || control.sources.includes(source));

export const resultCounts = (controls: ReadonlyArray<ProtectingControl>): Record<ControlResult, number> => {
  const countOf = (result: ControlResult): number => controls.filter((control) => control.result === result).length;
  return { failed: countOf('failed'), passed: countOf('passed'), untested: countOf('untested') };
};

/** Each connector a control's results come from, with how many controls it speaks for, most first. */
export const sourceCounts = (controls: ReadonlyArray<ProtectingControl>): Array<{ source: string, count: number }> =>
  [...Map.groupBy(controls.flatMap((control) => control.sources), (source) => source)]
    .map(([source, found]) => ({ source, count: found.length }))
    .toSorted((a, b) => b.count - a.count || a.source.localeCompare(b.source));
