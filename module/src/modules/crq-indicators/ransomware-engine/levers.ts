import type { CoverageBucket, StrengthRung } from '../../controls/capability/constants';
import type {
  RansomwareEngineConfig, RansomwareEngineInputs, RansomwareLever, RansomwarePlanReduction, RansomwarePlanUpgrade,
} from './types';
import type { ControlColumns, RansomwareWorlds } from './worlds';
import { COVERAGE_BUCKETS, STRENGTH_RUNGS } from '../../controls/capability/constants';
import { nextCoverageBucket, nextStrengthRung } from '../engine/attack-run-worlds';
import { spreadOf } from '../engine/engine-run';
import { RANSOMWARE_CONTROL_IDS } from './constants';
import { attemptScaleOf, evaluateAtPoint } from './evaluate';
import { coverageColumn, pointAt, remediationColumn, strengthColumn } from './worlds';

type Columns = ControlColumns;

const NO_REDUCTION: RansomwarePlanReduction = { aleReductionMean: 0, aleReductionP10: 0, aleReductionP90: 0 };

const declaredOf = (inputs: RansomwareEngineInputs, id: string): { strengthRung: StrengthRung, coverageBucket: CoverageBucket } => {
  const control = inputs.controls.find((candidate) => candidate.id === id);
  return { strengthRung: control?.strengthRung ?? 'L0', coverageBucket: control?.coverageBucket ?? 'L0' };
};

/** The loss of every world with some controls' columns swapped, all else on the same cells. */
const aleWithSwapped = (
  inputs: RansomwareEngineInputs,
  config: RansomwareEngineConfig,
  worlds: RansomwareWorlds,
  swapped: ReadonlyMap<string, Columns>,
): Float64Array => {
  const scale = attemptScaleOf(inputs, config);
  const ale = new Float64Array(worlds.size);
  for (let world = 0; world < worlds.size; world += 1) {
    ale[world] = evaluateAtPoint(pointAt(worlds, world, scale, swapped), inputs, config).ale;
  }
  return ale;
};

const reductionOf = (baseline: Float64Array, raised: Float64Array): RansomwarePlanReduction => {
  const reduction = new Float64Array(baseline.length);
  for (let world = 0; world < baseline.length; world += 1) {
    reduction[world] = baseline[world] - raised[world];
  }
  const { mean, p10, p90 } = spreadOf(reduction);
  return { aleReductionMean: mean, aleReductionP10: p10, aleReductionP90: p90 };
};

/** The control's own columns at a rung and a bucket, reusing the baseline column of the axis that does not move. */
const columnsAt = (
  config: RansomwareEngineConfig,
  worlds: RansomwareWorlds,
  id: string,
  current: { strengthRung: StrengthRung, coverageBucket: CoverageBucket },
  target: { strengthRung: StrengthRung, coverageBucket: CoverageBucket },
): Columns => ({
  strength: target.strengthRung === current.strengthRung && worlds.strength[id] !== undefined
    ? worlds.strength[id]
    : strengthColumn(config, worlds.seed, worlds.size, id, target.strengthRung),
  coverage: target.coverageBucket === current.coverageBucket && worlds.coverage[id] !== undefined
    ? worlds.coverage[id]
    : coverageColumn(config, worlds.seed, worlds.size, id, target.coverageBucket),
  ...(id === 'PATCH'
    ? { remediation: target.strengthRung === current.strengthRung ? worlds.remediation : remediationColumn(config, worlds.seed, worlds.size, target.strengthRung) }
    : {}),
});

/**
 * Every lever of every control the engine reads, priced on the baseline's own worlds and sorted by
 * mean reduction. A lever that moves nothing is kept with a zero reason, since the report shows it.
 */
export const priceLevers = (
  inputs: RansomwareEngineInputs,
  config: RansomwareEngineConfig,
  worlds: RansomwareWorlds,
  baseline: Float64Array,
): ReadonlyArray<RansomwareLever> => {
  const levers: Array<RansomwareLever> = [];
  for (const id of RANSOMWARE_CONTROL_IDS) {
    const current = declaredOf(inputs, id);
    const unrated = current.strengthRung === 'L0';
    const undeployed = current.coverageBucket === 'L0';
    const moves: Array<{ dimension: RansomwareLever['dimension'], target: typeof current }> = [];
    if (unrated && undeployed) {
      moves.push({ dimension: 'deploy', target: { strengthRung: 'L1', coverageBucket: 'L1' } });
    } else {
      if (!undeployed && current.strengthRung !== 'L3') {
        moves.push({ dimension: 'strength', target: { ...current, strengthRung: nextStrengthRung(current.strengthRung) } });
      }
      if (!unrated && current.coverageBucket !== 'L3') {
        moves.push({ dimension: 'coverage', target: { ...current, coverageBucket: nextCoverageBucket(current.coverageBucket) } });
      }
    }
    for (const { dimension, target } of moves) {
      const raised = aleWithSwapped(inputs, config, worlds, new Map([[id, columnsAt(config, worlds, id, current, target)]]));
      const reduction = reductionOf(baseline, raised);
      levers.push({
        controlExternalId: id,
        dimension,
        currentStrength: current.strengthRung,
        upgradedStrength: target.strengthRung,
        currentCoverage: current.coverageBucket,
        upgradedCoverage: target.coverageBucket,
        ...reduction,
        zeroReason: reduction.aleReductionMean === 0 && reduction.aleReductionP10 === 0 && reduction.aleReductionP90 === 0 ? 'actor-repertoire' : null,
      });
    }
  }
  return levers.sort((left, right) => right.aleReductionMean - left.aleReductionMean
    || left.controlExternalId.localeCompare(right.controlExternalId)
    || left.dimension.localeCompare(right.dimension));
};

/** A whole plan priced on the same worlds, the controls it raises swapped together; a move to or below the current rung is ignored. */
export const pricePlan = (
  inputs: RansomwareEngineInputs,
  config: RansomwareEngineConfig,
  worlds: RansomwareWorlds,
  baseline: Float64Array,
  upgrades: ReadonlyArray<RansomwarePlanUpgrade>,
): RansomwarePlanReduction => {
  const targets = new Map<string, { strengthRung: StrengthRung, coverageBucket: CoverageBucket }>();
  for (const upgrade of upgrades) {
    const held = targets.get(upgrade.controlExternalId) ?? declaredOf(inputs, upgrade.controlExternalId);
    targets.set(upgrade.controlExternalId, {
      strengthRung: STRENGTH_RUNGS[Math.max(STRENGTH_RUNGS.indexOf(held.strengthRung), STRENGTH_RUNGS.indexOf(upgrade.strengthRung))],
      coverageBucket: COVERAGE_BUCKETS[Math.max(COVERAGE_BUCKETS.indexOf(held.coverageBucket), COVERAGE_BUCKETS.indexOf(upgrade.coverageBucket))],
    });
  }
  const swapped = new Map<string, Columns>();
  for (const [id, target] of targets) {
    const current = declaredOf(inputs, id);
    if (target.strengthRung !== current.strengthRung || target.coverageBucket !== current.coverageBucket) {
      swapped.set(id, columnsAt(config, worlds, id, current, target));
    }
  }
  return swapped.size === 0 ? NO_REDUCTION : reductionOf(baseline, aleWithSwapped(inputs, config, worlds, swapped));
};
