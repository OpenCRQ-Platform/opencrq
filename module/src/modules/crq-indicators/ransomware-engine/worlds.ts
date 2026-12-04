import type { CoverageBucket, StrengthRung } from '../../controls/capability/constants';
import type { JudgmentName, Range, RansomwareConstants, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint } from './types';
import { uniformColumn } from '../engine/attack-run-worlds';
import { stratifiedPert } from '../engine/engine-run';
import { logNormalFromP5P95, logNormalQuantile } from '../engine/distributions';
import { deriveSeed } from '../engine/prng';

/** The columns a world run reads, one cell per world. Every column owns its seed, keyed by what it draws. */
export interface RansomwareWorlds {
  readonly size: number,
  readonly seed: string,
  readonly attempts: Float64Array,
  readonly magnitude: Float64Array,
  /** The share of the year a known flaw is open, blended by PATCH's coverage between its rung's remediation time and the default. */
  readonly openShare: Float64Array,
  /** Exploited-flaw arrivals a year, and the default remediation days, the two the open share is read from. */
  readonly arrival: Float64Array,
  readonly defaultDays: Float64Array,
  /** Remediation days at PATCH's declared rung; null when PATCH is not rated, which leaves the default. */
  readonly remediation: Float64Array | null,
  readonly adminShare: Float64Array,
  readonly stateShare: Float64Array,
  readonly judgments: Readonly<Record<JudgmentName, Float64Array>>,
  readonly strength: Readonly<Record<string, Float64Array>>,
  readonly coverage: Readonly<Record<string, Float64Array>>,
}

/** A control's columns on the cells of a world; PATCH also carries the remediation days its rung draws. */
export interface ControlColumns {
  readonly strength: Float64Array,
  readonly coverage: Float64Array,
  readonly remediation?: Float64Array | null,
}

const NOTHING: Range = { min: 0, likely: 0, max: 0 };

export const strengthRangeOf = (constants: RansomwareConstants, rung: StrengthRung): Range => {
  switch (rung) {
    case 'L0':
      return NOTHING;
    case 'L1':
      return constants.strengthL1.value;
    case 'L2':
      return constants.strengthL2.value;
    case 'L3':
      return constants.strengthL3.value;
  }
};

export const coverageRangeOf = (constants: RansomwareConstants, bucket: CoverageBucket): Range => {
  switch (bucket) {
    case 'L0':
      return NOTHING;
    case 'L1':
      return constants.coverageL1.value;
    case 'L2':
      return constants.coverageL2.value;
    case 'L3':
      return constants.coverageL3.value;
  }
};

const constantColumn = (size: number, value: number): Float64Array => new Float64Array(size).fill(value);

/** A judgment's column: a PERT on its range when the departure is on, its reference model value otherwise. */
const judgmentColumn = (config: RansomwareEngineConfig, seed: string, size: number, name: JudgmentName, range: Range, value: number): Float64Array =>
  (config.departures.judgmentRanges
    ? stratifiedPert(range, size, deriveSeed(seed, `judgment:${name}`))
    : constantColumn(size, value));

const attemptsColumn = (inputs: RansomwareEngineInputs, config: RansomwareEngineConfig, seed: string, size: number): Float64Array => {
  const { min, max } = inputs.attemptsPerYear;
  const key = deriveSeed(seed, 'attempts');
  if (!config.departures.logNormalAttempts || min <= 0) {
    return stratifiedPert(inputs.attemptsPerYear, size, key);
  }
  const { mu, sigma } = logNormalFromP5P95(min, max);
  return uniformColumn(size, key).map((probability) => logNormalQuantile(mu, sigma, probability));
};

/** A control's strength at a rung, on the cells of its own keyed column. */
export const strengthColumn = (config: RansomwareEngineConfig, seed: string, size: number, id: string, rung: StrengthRung): Float64Array =>
  stratifiedPert(strengthRangeOf(config.constants, rung), size, deriveSeed(seed, `strength:${id}`));

/** A control's coverage at a bucket, on the cells of its own keyed column; complete coverage is drawn, not fixed at 1. */
export const coverageColumn = (config: RansomwareEngineConfig, seed: string, size: number, id: string, bucket: CoverageBucket): Float64Array => {
  const key = deriveSeed(seed, `coverage:${id}`);
  if (bucket !== 'L3') {
    return stratifiedPert(coverageRangeOf(config.constants, bucket), size, key);
  }
  const { floor, shape } = config.constants.completeCoverage.value;
  return uniformColumn(size, key).map((probability) => floor + (1 - floor) * probability ** (1 / shape));
};

/** The days a flaw stays open at a Patch Management rung; an unrated PATCH leaves the default. */
export const remediationRangeOf = (constants: RansomwareConstants, rung: StrengthRung): Range =>
  (rung === 'L0' ? constants.remediationDays.value : constants.patchRemediationDays.value[rung]);

/**
 * PATCH's remediation days at a rung; null when the rung is the default. It reads the cells of the
 * default column, so in every world a higher rung is a shorter time and no lever reads as negative.
 */
export const remediationColumn = (config: RansomwareEngineConfig, seed: string, size: number, rung: StrengthRung): Float64Array | null =>
  (rung === 'L0' ? null : stratifiedPert(remediationRangeOf(config.constants, rung), size, deriveSeed(seed, 'remediation-days')));

const openShareOf = (arrival: number, days: number): number => 1 - Math.exp(-(arrival * days) / 365);

/** The open share of one world: PATCH's coverage blends its rung's remediation time with the default one. */
const blendedOpenShare = (arrival: number, defaultDays: number, remediationDays: number | null, coverage: number): number => {
  const byDefault = openShareOf(arrival, defaultDays);
  return remediationDays === null || coverage === 0
    ? byDefault
    : coverage * openShareOf(arrival, remediationDays) + (1 - coverage) * byDefault;
};

/**
 * Draws the year of every world. A column never depends on another: removing a control, or raising
 * it a rung, moves no other draw, so a what-if differs from its baseline by that control alone.
 */
export const drawWorlds = (
  inputs: RansomwareEngineInputs,
  config: RansomwareEngineConfig,
  size: number,
  seed: string,
): RansomwareWorlds => {
  const { constants } = config;
  const magnitude = new Float64Array(size);
  inputs.lossPerEncryption.forEach((range, index) => {
    const column = stratifiedPert(range, size, deriveSeed(seed, `magnitude:${index}`));
    for (let world = 0; world < size; world += 1) {
      magnitude[world] += column[world];
    }
  });
  const arrival = stratifiedPert(constants.kevArrival.value, size, deriveSeed(seed, 'kev-arrival'));
  const defaultDays = stratifiedPert(constants.remediationDays.value, size, deriveSeed(seed, 'remediation-days'));
  const strength: Record<string, Float64Array> = {};
  const coverage: Record<string, Float64Array> = {};
  for (const control of inputs.controls) {
    strength[control.id] = strengthColumn(config, seed, size, control.id, control.strengthRung);
    coverage[control.id] = coverageColumn(config, seed, size, control.id, control.coverageBucket);
  }
  const patchRung = inputs.controls.find((control) => control.id === 'PATCH')?.strengthRung ?? 'L0';
  const remediation = remediationColumn(config, seed, size, patchRung);
  const openShare = new Float64Array(size);
  for (let world = 0; world < size; world += 1) {
    openShare[world] = blendedOpenShare(arrival[world], defaultDays[world], remediation?.[world] ?? null, coverage.PATCH?.[world] ?? 0);
  }
  return {
    size,
    seed,
    attempts: attemptsColumn(inputs, config, seed, size),
    magnitude,
    openShare,
    arrival,
    defaultDays,
    remediation,
    adminShare: stratifiedPert(constants.adminShare.value, size, deriveSeed(seed, 'admin-share')),
    stateShare: stratifiedPert(inputs.stateShare, size, deriveSeed(seed, 'state-share')),
    judgments: {
      click: judgmentColumn(config, seed, size, 'click', constants.clickRange.value, constants.click.value),
      validCredentialShare: judgmentColumn(config, seed, size, 'validCredentialShare', constants.validCredentialShareRange.value, constants.validCredentialShare.value),
      credentialLureShare: judgmentColumn(config, seed, size, 'credentialLureShare', constants.credentialLureShareRange.value, constants.credentialLureShare.value),
      remoteServiceCredentialShare: judgmentColumn(
        config, seed, size, 'remoteServiceCredentialShare', constants.remoteServiceCredentialShare.value, constants.remoteServiceCredentialShare.value.likely,
      ),
    },
    strength,
    coverage,
  };
};

/** One world as a point, its attempts scaled and the columns of some controls swapped for what-if ones. */
export const pointAt = (
  worlds: RansomwareWorlds,
  world: number,
  attemptScale: number,
  swapped: ReadonlyMap<string, ControlColumns> = new Map(),
): RansomwarePoint => {
  const strength: Record<string, number> = {};
  const coverage: Record<string, number> = {};
  for (const id of Object.keys(worlds.strength)) {
    strength[id] = worlds.strength[id][world];
    coverage[id] = worlds.coverage[id][world];
  }
  let remediation = worlds.remediation;
  for (const [id, columns] of swapped) {
    strength[id] = columns.strength[world];
    coverage[id] = columns.coverage[world];
    if (id === 'PATCH' && columns.remediation !== undefined) {
      remediation = columns.remediation;
    }
  }
  const patched = swapped.has('PATCH');
  return {
    attempts: worlds.attempts[world] * attemptScale,
    magnitude: worlds.magnitude[world],
    openShare: patched
      ? blendedOpenShare(worlds.arrival[world], worlds.defaultDays[world], remediation?.[world] ?? null, coverage.PATCH ?? 0)
      : worlds.openShare[world],
    adminShare: worlds.adminShare[world],
    stateShare: worlds.stateShare[world],
    strength,
    coverage,
    judgments: {
      click: worlds.judgments.click[world],
      validCredentialShare: worlds.judgments.validCredentialShare[world],
      credentialLureShare: worlds.judgments.credentialLureShare[world],
      remoteServiceCredentialShare: worlds.judgments.remoteServiceCredentialShare[world],
    },
  };
};
