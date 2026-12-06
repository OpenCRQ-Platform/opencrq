import type { CoverageBucket, StrengthReferenceRung, StrengthRung } from '../../controls/capability/constants';
import type { LayerParentPosture } from '../../controls/capability/layers';
import type { MeasuredAssetCounts } from '../../controls/capability/measured-coverage';
import type { AttackRunControlState, AttackRunWorldDraw } from './attack-run-evaluation';
import type { PhishingStageName } from './attack-run-constants';
import type { AttackRunDeclaredKind } from './attack-run-law';
import type { BinomialTables } from './binomial-quantile';
import {
  COVERAGE_BUCKETS,
  coverageCoefficient,
  STRENGTH_BY_RUNG,
  STRENGTH_RUNGS,
} from '../../controls/capability/constants';
import { cappedCoverage, layerCoverageCap } from '../../controls/capability/layers';
import {
  isTested,
  measuredCoverage,
  measuredCoverageOfWorld,
  measuredDeclaredShare,
  untestedAssets,
} from '../../controls/capability/measured-coverage';
import { ATTACK_RUN_THETA_CAP, phishingStageAnchorOf } from './attack-run-constants';
import { createBinomialTables } from './binomial-quantile';
import { decryptionArrivalYear } from './decryption-horizon';
import { createPrng, deriveSeed } from './prng';

/**
 * The worlds a run is evaluated on: one hypothesis per world about what holds for a whole year,
 * and nothing about the attack.
 *
 * A control is read at its declared strength and coverage in every world. What a
 * world draws is what holds for the year: which CVE exploits circulate, which families hold an
 * unknown flaw, the uniforms the sabotage knockouts are decided against, the year a quantum
 * computer able to decrypt today's key exchange arrives, and, for a measured control a test
 * reached, how much of what its tests did not prove is protected. Each drawn quantity
 * owns a **shuffled permutation of the unit interval's `N` cells**, keyed by a stable identity, and
 * world `i` reads cell `i` of it. Two consequences the engine cannot do without:
 *
 * - **Exact marginals.** The share of worlds whose uniform falls below a threshold equals that
 *   threshold exactly, not within a binomial tolerance, and raising the threshold flips exactly the
 *   worlds between the two rather than a binomial count around them.
 * - **Shared worlds.** Removing a control or a CVE from the set shifts no other draw, because
 *   nothing is keyed on iteration order, so a baseline and a what-if differ by the perturbation
 *   alone and their difference carries no simulation noise.
 *
 * Coverage is the share of the assets a control protects, so it multiplies the efficacy at every
 * attempt, `theta x c`, and an attacker visiting several assets meets the uncovered ones.
 */

/** One function of a control, prevention or detection, at its declaration and one step up. */
export interface AttackRunAxisValues {
  readonly strength: number,
  readonly upgradedStrength: number,
}

/** The strength a control reads at its own phishing stage, where a stage anchor stands in for the shared rung scale. */
export interface AttackRunStageStrength {
  readonly strength: number,
  readonly upgradedStrength: number,
  readonly byRung: Readonly<Record<StrengthReferenceRung, number>>,
}

export interface AttackRunControlWorldSpec {
  readonly capabilityExternalId: string,
  /** A layer's control: the layer reads its knockout draw, so whatever takes the control down takes the layer down in the same world. */
  readonly parentCapabilityExternalId?: string,
  /** A layer's control's coverage, which the layer's declared coverage counts at most at; absent for a control that is no layer. */
  readonly coverageCap?: number,
  readonly coverage: number,
  readonly upgradedCoverage: number,
  readonly prevent: AttackRunAxisValues,
  readonly detect: AttackRunAxisValues,
  /** Absent for a control with no anchor at the stage its edges place it at: its prevent strength is read there too. */
  readonly phishingStage?: AttackRunStageStrength,
  /** Present for a control whose coverage the scenario measures, so a target bucket reaches its untested assets only. */
  readonly measured?: MeasuredAssetCounts,
  /** With `measured`, the declared share of an asset at the declaration and one bucket up, which a world draws the unproven share at. */
  readonly measuredShare?: { readonly declared: number, readonly upgraded: number },
}

/**
 * The uniforms a measured control's unproven share is drawn from, one per world: how many of its
 * untested assets, and how many of its passing ones beyond their test's reach, the world protects.
 */
export interface MeasuredDraw {
  readonly untested: Float64Array,
  readonly beyondReach: Float64Array,
  /** The run's binomial tables, shared by its measured controls. */
  readonly binomial: BinomialTables,
}

export interface AttackRunControlDeclaration {
  readonly capabilityExternalId: string,
  readonly strengthRung: StrengthRung,
  readonly coverageBucket: CoverageBucket,
  /** The scenario's assets the control should protect, for a control whose coverage is measured on them. */
  readonly measured?: MeasuredAssetCounts,
  /** Present for a layer: its control on the run's scope, whether or not the run reads the control. */
  readonly parent?: LayerParentPosture,
}

export interface ControlWorldColumns extends AttackRunControlWorldSpec {
  /** One column per obstacle: the knockout is redrawn at every obstacle and never carried forward. */
  readonly knockout: ReadonlyArray<Float64Array>,
  /** The strength lever has nowhere to go: the control already declares the top rung. */
  readonly strengthIsMaximal: boolean,
  /** The coverage lever has nowhere to go: the control already declares full coverage. */
  readonly coverageIsMaximal: boolean,
  /** Present for a measured control a test reached; without it the control reads its mean coverage in every world. */
  readonly measuredDraw?: MeasuredDraw,
}

export interface AttackRunWorlds {
  readonly worlds: number,
  readonly controls: ReadonlyArray<ControlWorldColumns>,
  readonly reactionTimeHours: PertRange,
  /**
   * Per CVE, in the order given, the uniform its exploit in circulation is decided against.
   * Keyed by the CVE's `cve` row id, so a flaw priced alone and the same flaw priced among
   * thousands read the same worlds.
   */
  readonly cveUniform: Array<Float64Array>,
  /** Per family, in the order given, the uniform its unknown flaw floor is decided against. */
  readonly familyUniform: Array<Float64Array>,
  /** The drawn kinds, in the order given, and per kind the uniform its count is read from. */
  readonly declaredKinds: ReadonlyArray<AttackRunDeclaredKind>,
  readonly declaredUniform: Array<Float64Array>,
  /** Per world, the calendar year a decrypting quantum computer arrives (`decryption-horizon.ts`), `Infinity` for never. */
  readonly decryptionArrivalYear: Float64Array,
}

export interface PertRange {
  readonly min: number,
  readonly likely: number,
  readonly max: number,
}

export const nextStrengthRung = (rung: StrengthRung): StrengthRung =>
  STRENGTH_RUNGS[Math.min(STRENGTH_RUNGS.indexOf(rung) + 1, STRENGTH_RUNGS.length - 1)];

export const nextCoverageBucket = (bucket: CoverageBucket): CoverageBucket =>
  COVERAGE_BUCKETS[Math.min(COVERAGE_BUCKETS.indexOf(bucket) + 1, COVERAGE_BUCKETS.length - 1)];

/** A declared bucket's coverage, which a measured control applies to what its tests did not prove, and a layer at most at its control's. */
export const coverageAt = (bucket: CoverageBucket, measured: MeasuredAssetCounts | undefined, cap: number | undefined): number => {
  if (measured !== undefined) {
    return measuredCoverage(measured, bucket, cap);
  }
  return cap === undefined ? coverageCoefficient(bucket) : cappedCoverage(bucket, cap);
};

/**
 * A measured control's coverage in one world, its unproven share drawn at `declaredShare`; null
 * where nothing is drawn, with no world given or no test reaching the control's assets.
 */
const drawnCoverage = (
  draw: MeasuredDraw | undefined,
  measured: MeasuredAssetCounts | undefined,
  declaredShare: number,
  world: number | undefined,
): number | null => {
  if (draw === undefined || measured === undefined || world === undefined || !isTested(measured)) {
    return null;
  }
  return measuredCoverageOfWorld(
    measured,
    draw.binomial.quantile(untestedAssets(measured), declaredShare, draw.untested[world]),
    draw.binomial.quantile(measured.passed, declaredShare, draw.beyondReach[world]),
  );
};

/**
 * A control's strength: the shared rung ladder the finding score also reads. `L0` instantiates no
 * edge at all, which is the undeployed anchor and not a weak control. Coverage does not enter it:
 * the world layer multiplies it into the efficacy.
 */
export const declaredStrength = (rung: StrengthRung): number =>
  (rung === 'L0' ? 0 : Math.min(STRENGTH_BY_RUNG[rung], ATTACK_RUN_THETA_CAP));

/** A rung's anchor; `L0` instantiates no edge, so it carries no strength at the stage either. */
export const anchoredStrength = (byRung: Readonly<Record<StrengthReferenceRung, number>>, rung: StrengthRung): number =>
  (rung === 'L0' ? 0 : byRung[rung]);

/**
 * What a tenant's declaration means to the world layer, one control at a time. `phishingStage` is the
 * stage of a phishing campaign the control's prevent edges place it at: where an anchor exists for
 * the capability there, the stage reads that strength and not the shared scale's.
 */
export const controlWorldSpec = (
  declaration: AttackRunControlDeclaration,
  { phishingStage = null }: { phishingStage?: PhishingStageName | null } = {},
): AttackRunControlWorldSpec => {
  const axis: AttackRunAxisValues = {
    strength: declaredStrength(declaration.strengthRung),
    upgradedStrength: declaredStrength(nextStrengthRung(declaration.strengthRung)),
  };
  const anchor = phishingStageAnchorOf(declaration.capabilityExternalId, phishingStage);
  const { parent } = declaration;
  const coverageCap = parent === undefined ? undefined : layerCoverageCap(parent);
  return {
    capabilityExternalId: declaration.capabilityExternalId,
    ...(parent === undefined ? {} : { parentCapabilityExternalId: parent.capabilityExternalId, coverageCap }),
    coverage: coverageAt(declaration.coverageBucket, declaration.measured, coverageCap),
    upgradedCoverage: coverageAt(nextCoverageBucket(declaration.coverageBucket), declaration.measured, coverageCap),
    prevent: axis,
    detect: axis,
    ...(declaration.measured === undefined ? {} : {
      measured: declaration.measured,
      measuredShare: {
        declared: measuredDeclaredShare(declaration.coverageBucket, coverageCap),
        upgraded: measuredDeclaredShare(nextCoverageBucket(declaration.coverageBucket), coverageCap),
      },
    }),
    ...(anchor === null ? {} : {
      phishingStage: {
        strength: anchoredStrength(anchor, declaration.strengthRung),
        upgradedStrength: anchoredStrength(anchor, nextStrengthRung(declaration.strengthRung)),
        byRung: anchor,
      },
    }),
  };
};

/** The `N` stratification cell centres read through one shuffled permutation, seeded by a stable identity. */
const uniformColumn = (size: number, seed: number): Float64Array => {
  const cells = new Int32Array(size);
  for (let index = 0; index < size; index += 1) {
    cells[index] = index;
  }
  const random = createPrng(seed);
  for (let index = size - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const held = cells[index];
    cells[index] = cells[swap];
    cells[swap] = held;
  }
  const values = new Float64Array(size);
  for (let index = 0; index < size; index += 1) {
    values[index] = (cells[index] + 0.5) / size;
  }
  return values;
};

/**
 * A drawn kind's count in a world: uniform on a log scale between its bounds, as many chances
 * between 251 and 500 as between 500 and 1,000, and uniform on a range starting at 0, rounded to
 * an integer. What returns is the internal virtual assets, the draw less what the kind holds.
 */
export const declaredVirtualCount = (declared: AttackRunDeclaredKind, uniform: number): number => {
  const { low, high } = declared;
  const drawn = low === 0 ? uniform * high : low * (high / low) ** uniform;
  return Math.max(0, Math.min(high, Math.max(low, Math.round(drawn))) - declared.held);
};

export const buildAttackRunWorlds = ({
  controls, obstacleCount, reactionTimeHours, worlds, seed, cveIds, familyIds, declaredKinds = [],
}: {
  controls: ReadonlyArray<AttackRunControlWorldSpec>,
  obstacleCount: number,
  reactionTimeHours: PertRange,
  worlds: number,
  seed: string,
  cveIds: ReadonlyArray<string>,
  familyIds: ReadonlyArray<string>,
  declaredKinds?: ReadonlyArray<AttackRunDeclaredKind>,
}): AttackRunWorlds => {
  const binomial = createBinomialTables();
  return {
    worlds,
    controls: controls.map((spec) => ({
      ...spec,
      knockout: Array.from({ length: obstacleCount }, (_, obstacleIndex) =>
        uniformColumn(worlds, deriveSeed(seed, `knockout:${obstacleIndex}:${spec.parentCapabilityExternalId ?? spec.capabilityExternalId}`))),
      strengthIsMaximal: spec.prevent.strength === spec.prevent.upgradedStrength
      && spec.detect.strength === spec.detect.upgradedStrength,
      coverageIsMaximal: spec.coverage === spec.upgradedCoverage,
      ...(spec.measured === undefined || !isTested(spec.measured) ? {} : {
        measuredDraw: {
          untested: uniformColumn(worlds, deriveSeed(seed, `measured-untested:${spec.capabilityExternalId}`)),
          beyondReach: uniformColumn(worlds, deriveSeed(seed, `measured-beyond-reach:${spec.capabilityExternalId}`)),
          binomial,
        },
      }),
    })),
    reactionTimeHours,
    cveUniform: cveIds.map((cveId) => uniformColumn(worlds, deriveSeed(seed, `cve:${cveId}`))),
    familyUniform: familyIds.map((familyId) => uniformColumn(worlds, deriveSeed(seed, `floor:${familyId}`))),
    declaredKinds,
    declaredUniform: declaredKinds.map((declared) => uniformColumn(worlds, deriveSeed(seed, `declared:${declared.kind}`))),
    decryptionArrivalYear: uniformColumn(worlds, deriveSeed(seed, 'decryption-arrival')).map(decryptionArrivalYear),
  };
};

export interface ControlLever {
  readonly strength: 'declared' | 'upgraded',
  readonly coverage: 'declared' | 'upgraded',
}

export const DECLARED_LEVER: ControlLever = { strength: 'declared', coverage: 'declared' };

/**
 * A control at no coverage is absent, so it is never offered to sabotage. The coverage multiplies
 * last: at full coverage the efficacy is the strength bit for bit.
 */
const stateOf = (coverage: number, prevent: number, detect: number, stagePrevent?: number): AttackRunControlState => ({
  deployed: coverage > 0,
  preventEfficacy: prevent * coverage,
  detectEfficacy: detect * coverage,
  ...(stagePrevent === undefined ? {} : { phishingStageEfficacy: stagePrevent * coverage }),
});

const axisEfficacy = (axis: AttackRunAxisValues, lever: ControlLever): number =>
  (lever.strength === 'declared' ? axis.strength : axis.upgradedStrength);

/** The anchored strength at the lever's rung. */
const stageEfficacy = (spec: AttackRunControlWorldSpec, lever: ControlLever): number | undefined =>
  (spec.phishingStage === undefined
    ? undefined
    : (lever.strength === 'declared' ? spec.phishingStage.strength : spec.phishingStage.upgradedStrength));

/**
 * A control at a lever, in world `world` when given: a measured control a test reached then reads
 * that world's draw of its unproven share, any other control, and every control without a world,
 * its mean coverage.
 */
export const controlStateAt = (
  spec: AttackRunControlWorldSpec & { readonly measuredDraw?: MeasuredDraw },
  lever: ControlLever,
  world?: number,
): AttackRunControlState => {
  const declared = lever.coverage === 'declared';
  const share = declared ? spec.measuredShare?.declared : spec.measuredShare?.upgraded;
  return stateOf(
    (share === undefined ? null : drawnCoverage(spec.measuredDraw, spec.measured, share, world))
      ?? (declared ? spec.coverage : spec.upgradedCoverage),
    axisEfficacy(spec.prevent, lever),
    axisEfficacy(spec.detect, lever),
    stageEfficacy(spec, lever),
  );
};

/**
 * What a control prevents in every world at its declaration, which the law reads to price what the
 * declared posture already holds without waiting for a world. It is the world's own efficacy, not a
 * second computation of it.
 */
export const declaredPreventEfficacy = (spec: AttackRunControlWorldSpec): number =>
  controlStateAt(spec, DECLARED_LEVER).preventEfficacy;

export interface ControlTarget {
  readonly strengthRung: StrengthRung,
  readonly coverageBucket: CoverageBucket,
  /** Other verdicts for a measured control's assets than the run read, the bucket still reaching the untested ones. */
  readonly measured?: MeasuredAssetCounts,
  /** A layer's cap at its control's target posture, for a plan moving the control; absent, the cap the run read. */
  readonly coverageCap?: number,
}

/**
 * One control at a target posture. Written beside `controlStateAt` rather than as a third value of
 * `ControlLever`: that union is read by ternaries, which would route an unknown value to the
 * upgraded arm in silence.
 */
export const targetStateAt = (columns: ControlWorldColumns, target: ControlTarget, world?: number): AttackRunControlState => {
  const measured = target.measured ?? columns.measured;
  const cap = target.coverageCap ?? columns.coverageCap;
  return stateOf(
    drawnCoverage(columns.measuredDraw, measured, measuredDeclaredShare(target.coverageBucket, cap), world)
      ?? coverageAt(target.coverageBucket, measured, cap),
    declaredStrength(target.strengthRung),
    declaredStrength(target.strengthRung),
    columns.phishingStage === undefined
      ? undefined
      : anchoredStrength(columns.phishingStage.byRung, target.strengthRung),
  );
};

export const worldDrawAt = (worlds: AttackRunWorlds, world: number): AttackRunWorldDraw => {
  const states = worlds.controls.map((columns) => controlStateAt(columns, DECLARED_LEVER, world));
  return {
    deployed: states.map((state) => state.deployed),
    preventEfficacy: states.map((state) => state.preventEfficacy),
    detectEfficacy: states.map((state) => state.detectEfficacy),
    phishingStageEfficacy: states.map((state) => state.phishingStageEfficacy),
    knockoutUniform: worlds.controls.map((columns) => columns.knockout.map((column) => column[world])),
    reactionTimeHours: worlds.reactionTimeHours,
    cveUniform: Float64Array.from(worlds.cveUniform, (column) => column[world]),
    familyUniform: Float64Array.from(worlds.familyUniform, (column) => column[world]),
    ...(worlds.declaredKinds.length === 0 ? {} : {
      declaredCount: Float64Array.from(worlds.declaredKinds, (declared, index) => declaredVirtualCount(declared, worlds.declaredUniform[index][world])),
    }),
    decryptionArrivalYear: worlds.decryptionArrivalYear[world],
  };
};
