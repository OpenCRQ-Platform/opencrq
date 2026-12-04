import type { CoverageBucket, StrengthRung } from '../../controls/capability/constants';
import type {
  EntryEffectKey, EntryTarget, JudgmentName, Range, RansomwareConstants, RansomwareControlInput, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePatchDelays, RansomwarePoint,
} from './types';
import { uniformColumn } from '../engine/attack-run-worlds';
import { stratifiedPert } from '../engine/engine-run';
import { logNormalFromP5P95, logNormalQuantile } from '../engine/distributions';
import { deriveSeed } from '../engine/prng';
import { ENTRY_EFFECT_KEYS, ENTRY_TARGET_IDS, isRansomwareControlId } from './constants';
import { measuredRemediationRange } from './patch-delays';

/** The columns a world run reads, one cell per world. Every column owns its seed, keyed by what it draws. */
export interface RansomwareWorlds {
  readonly size: number,
  readonly seed: string,
  readonly attempts: Float64Array,
  readonly magnitude: Float64Array,
  /** The part of `magnitude` drawn by the downtime drivers. */
  readonly downtimeMagnitude: Float64Array,
  /** The loss of one encryption; `magnitude` itself unless `recoveryFromBackups` is on. */
  readonly encryptedMagnitude: Float64Array,
  /** Restored share of an encryption with no backups, and the downtime multiple of what is not restored; null unless `recoveryFromBackups` is on. */
  readonly restoredWithoutBackups: Float64Array | null,
  readonly unrestoredDowntimeRatio: Float64Array | null,
  /** Restored share at BKP's declared rung; null when BKP is not declared or the departure is off. */
  readonly restoredWithBackups: Float64Array | null,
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
  /** Strength at initial access, keyed `<control>:<entry key>`. */
  readonly entryStrength: Readonly<Record<string, Float64Array>>,
  /** Coverage on the targets a control declares, keyed `<control>:<target>`. */
  readonly targetCoverage: Readonly<Record<string, Float64Array>>,
}

/** A control's columns on the cells of a world; PATCH also carries the remediation days its rung draws. */
export interface ControlColumns {
  readonly strength: Float64Array,
  readonly coverage: Float64Array,
  readonly remediation?: Float64Array | null,
  /** BKP's restored share at its rung, under `recoveryFromBackups`. */
  readonly restoredWithBackups?: Float64Array | null,
  /** Its strength at initial access, keyed as `RansomwareWorlds.entryStrength`; every key of the control is listed. */
  readonly entryStrength?: Readonly<Record<string, Float64Array>>,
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

/** A control's strength cells times its drawn operating effectiveness; the column is returned as is when the config sets none for it. */
const withOperatingEffectiveness = (config: RansomwareEngineConfig, seed: string, size: number, id: string, column: Float64Array): Float64Array => {
  const range = isRansomwareControlId(id) ? config.operatingEffectiveness?.[id] : undefined;
  if (range === undefined) {
    return column;
  }
  const held = stratifiedPert(range, size, deriveSeed(seed, `operating-effectiveness:${id}`));
  return column.map((value, world) => value * held[world]);
};

/** A control's strength at a rung, on the cells of its own keyed column. */
export const strengthColumn = (config: RansomwareEngineConfig, seed: string, size: number, id: string, rung: StrengthRung): Float64Array =>
  withOperatingEffectiveness(config, seed, size, id, stratifiedPert(strengthRangeOf(config.constants, rung), size, deriveSeed(seed, `strength:${id}`)));

/** A control's coverage at a bucket, on the cells of its own keyed column; complete coverage is drawn, not fixed at 1. */
export const coverageColumn = (config: RansomwareEngineConfig, seed: string, size: number, id: string, bucket: CoverageBucket): Float64Array => {
  const key = deriveSeed(seed, `coverage:${id}`);
  if (bucket !== 'L3') {
    return stratifiedPert(coverageRangeOf(config.constants, bucket), size, key);
  }
  const { floor, shape } = config.constants.completeCoverage.value;
  return uniformColumn(size, key).map((probability) => floor + (1 - floor) * probability ** (1 / shape));
};

export const entryColumnKey = (controlId: string, key: EntryEffectKey): string => `${controlId}:${key}`;

export const targetColumnKey = (controlId: string, target: EntryTarget): string => `${controlId}:${target}`;

/** A control's coverage columns on the targets it declares, keyed `<control>:<target>`; none unless `entryTargets` is on. */
export const targetCoverageColumns = (
  config: RansomwareEngineConfig,
  seed: string,
  size: number,
  id: string,
  targetCoverage: RansomwareControlInput['targetCoverage'],
): Record<string, Float64Array> => {
  const columns: Record<string, Float64Array> = {};
  if (!config.departures.entryTargets || targetCoverage === undefined) {
    return columns;
  }
  for (const target of ENTRY_TARGET_IDS) {
    const bucket = targetCoverage[target];
    if (bucket !== undefined) {
      columns[targetColumnKey(id, target)] = coverageColumn(config, seed, size, targetColumnKey(id, target), bucket);
    }
  }
  return columns;
};

/** The entry keys the grid holds a cell for, for a control. */
export const entryKeysOf = (constants: RansomwareConstants, controlId: string): ReadonlyArray<EntryEffectKey> => {
  const cells = isRansomwareControlId(controlId) ? constants.entryStrength.value[controlId] : undefined;
  return cells === undefined ? [] : ENTRY_EFFECT_KEYS.filter((key) => cells[key] !== undefined);
};

/** A control's strength at initial access on one key: its grid cell at the rung, else the common scale. */
export const entryStrengthRangeOf = (constants: RansomwareConstants, controlId: string, key: EntryEffectKey, rung: StrengthRung): Range => {
  if (rung === 'L0') {
    return NOTHING;
  }
  const cell = isRansomwareControlId(controlId) ? constants.entryStrength.value[controlId]?.[key] : undefined;
  return cell?.[rung].range ?? strengthRangeOf(constants, rung);
};

/** A control's columns at initial access, one per grid key, keyed `<control>:<key>`; none unless `sourcedEntryStrength` is on. */
export const entryStrengthColumns = (config: RansomwareEngineConfig, seed: string, size: number, id: string, rung: StrengthRung): Record<string, Float64Array> => {
  const columns: Record<string, Float64Array> = {};
  if (!config.departures.sourcedEntryStrength) {
    return columns;
  }
  for (const key of entryKeysOf(config.constants, id)) {
    const column = entryColumnKey(id, key);
    columns[column] = withOperatingEffectiveness(
      config, seed, size, id, stratifiedPert(entryStrengthRangeOf(config.constants, id, key, rung), size, deriveSeed(seed, `entry-strength:${column}`)),
    );
  }
  return columns;
};

/** The restored share at a Backup rung, on the cells of one keyed column so a higher rung restores more in every world. */
export const restoredWithBackupsColumn = (config: RansomwareEngineConfig, seed: string, size: number, rung: StrengthRung): Float64Array =>
  stratifiedPert(config.constants.backupRestoredShare.value[rung].range, size, deriveSeed(seed, 'backup-restored:BKP'));

/**
 * What an encryption's downtime is multiplied by: the share restored from backups, blended by BKP's
 * coverage with the share restored without them, plus the rest at the unrestored downtime ratio.
 */
export const downtimeFactorOf = (restoredWithoutBackups: number, restoredWithBackups: number | null, coverage: number, ratio: number): number => {
  const restored = restoredWithBackups === null ? restoredWithoutBackups : coverage * restoredWithBackups + (1 - coverage) * restoredWithoutBackups;
  return restored + (1 - restored) * ratio;
};

export const encryptedMagnitudeOf = (magnitude: number, downtimeMagnitude: number, factor: number): number => magnitude + downtimeMagnitude * (factor - 1);

/** The days a flaw stays open at a Patch Management rung; an unrated PATCH leaves the default. */
export const remediationRangeOf = (constants: RansomwareConstants, rung: StrengthRung): Range =>
  (rung === 'L0' ? constants.remediationDays.value : constants.patchRemediationDays.value[rung]);

/** The window the observed flaws measure, when the departure is on and enough of them were observed. */
export const measuredWindowOf = (config: RansomwareEngineConfig, delays: RansomwarePatchDelays | undefined): Range | null =>
  (config.departures.patchMeasuredDelays && delays !== undefined ? measuredRemediationRange(delays, config.constants.patchMeasuredMinCves.value) : null);

/**
 * PATCH's remediation days at a rung; null when the rung is the default. It reads the cells of the
 * default column, so in every world a higher rung is a shorter time and no lever reads as negative.
 * A measured window replaces the rung's range on the same cells.
 */
export const remediationColumn = (
  config: RansomwareEngineConfig,
  seed: string,
  size: number,
  rung: StrengthRung,
  delays?: RansomwarePatchDelays,
): Float64Array | null => {
  if (rung === 'L0') {
    return null;
  }
  const range = measuredWindowOf(config, delays) ?? remediationRangeOf(config.constants, rung);
  return stratifiedPert(range, size, deriveSeed(seed, 'remediation-days'));
};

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
  const downtimeMagnitude = new Float64Array(size);
  inputs.lossPerEncryption.forEach((range, index) => {
    const column = stratifiedPert(range, size, deriveSeed(seed, `magnitude:${index}`));
    for (let world = 0; world < size; world += 1) {
      magnitude[world] += column[world];
      if (range.downtime === true) {
        downtimeMagnitude[world] += column[world];
      }
    }
  });
  const arrival = stratifiedPert(constants.kevArrival.value, size, deriveSeed(seed, 'kev-arrival'));
  const defaultDays = stratifiedPert(constants.remediationDays.value, size, deriveSeed(seed, 'remediation-days'));
  const strength: Record<string, Float64Array> = {};
  const coverage: Record<string, Float64Array> = {};
  const entryStrength: Record<string, Float64Array> = {};
  const targetCoverage: Record<string, Float64Array> = {};
  for (const control of inputs.controls) {
    strength[control.id] = strengthColumn(config, seed, size, control.id, control.strengthRung);
    coverage[control.id] = coverageColumn(config, seed, size, control.id, control.coverageBucket);
    Object.assign(entryStrength, entryStrengthColumns(config, seed, size, control.id, control.strengthRung));
    Object.assign(targetCoverage, targetCoverageColumns(config, seed, size, control.id, control.targetCoverage));
  }
  const patchRung = inputs.controls.find((control) => control.id === 'PATCH')?.strengthRung ?? 'L0';
  const remediation = remediationColumn(config, seed, size, patchRung, inputs.patchDelays);
  const openShare = new Float64Array(size);
  for (let world = 0; world < size; world += 1) {
    openShare[world] = blendedOpenShare(arrival[world], defaultDays[world], remediation?.[world] ?? null, coverage.PATCH?.[world] ?? 0);
  }
  const recovery = config.departures.recoveryFromBackups;
  const restoredWithoutBackups = recovery ? stratifiedPert(constants.backupRestoredShare.value.L0.range, size, deriveSeed(seed, 'backup-restored:L0')) : null;
  const unrestoredDowntimeRatio = recovery ? stratifiedPert(constants.unrestoredDowntimeRatio.value.range, size, deriveSeed(seed, 'unrestored-downtime-ratio')) : null;
  const backups = inputs.controls.find((control) => control.id === 'BKP');
  const restoredWithBackups = recovery && backups !== undefined ? restoredWithBackupsColumn(config, seed, size, backups.strengthRung) : null;
  let encryptedMagnitude = magnitude;
  if (restoredWithoutBackups !== null && unrestoredDowntimeRatio !== null) {
    encryptedMagnitude = magnitude.map((total, world) => encryptedMagnitudeOf(
      total,
      downtimeMagnitude[world],
      downtimeFactorOf(restoredWithoutBackups[world], restoredWithBackups?.[world] ?? null, coverage.BKP?.[world] ?? 0, unrestoredDowntimeRatio[world]),
    ));
  }
  return {
    size,
    seed,
    attempts: attemptsColumn(inputs, config, seed, size),
    magnitude,
    downtimeMagnitude,
    encryptedMagnitude,
    restoredWithoutBackups,
    unrestoredDowntimeRatio,
    restoredWithBackups,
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
    entryStrength,
    targetCoverage,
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
  const entryStrength: Record<string, number> = {};
  for (const [key, column] of Object.entries(worlds.entryStrength)) {
    entryStrength[key] = column[world];
  }
  const targetCoverage: Record<string, number> = {};
  for (const [key, column] of Object.entries(worlds.targetCoverage)) {
    targetCoverage[key] = column[world];
  }
  let remediation = worlds.remediation;
  let restoredWithBackups = worlds.restoredWithBackups;
  for (const [id, columns] of swapped) {
    strength[id] = columns.strength[world];
    coverage[id] = columns.coverage[world];
    for (const [key, column] of Object.entries(columns.entryStrength ?? {})) {
      entryStrength[key] = column[world];
    }
    if (id === 'PATCH' && columns.remediation !== undefined) {
      remediation = columns.remediation;
    }
    if (id === 'BKP' && columns.restoredWithBackups !== undefined) {
      restoredWithBackups = columns.restoredWithBackups;
    }
  }
  const encryptedMagnitude = worlds.restoredWithoutBackups !== null && worlds.unrestoredDowntimeRatio !== null && swapped.has('BKP')
    ? encryptedMagnitudeOf(
      worlds.magnitude[world],
      worlds.downtimeMagnitude[world],
      downtimeFactorOf(worlds.restoredWithoutBackups[world], restoredWithBackups?.[world] ?? null, coverage.BKP ?? 0, worlds.unrestoredDowntimeRatio[world]),
    )
    : worlds.encryptedMagnitude[world];
  const patched = swapped.has('PATCH');
  return {
    attempts: worlds.attempts[world] * attemptScale,
    magnitude: worlds.magnitude[world],
    encryptedMagnitude,
    openShare: patched
      ? blendedOpenShare(worlds.arrival[world], worlds.defaultDays[world], remediation?.[world] ?? null, coverage.PATCH ?? 0)
      : worlds.openShare[world],
    adminShare: worlds.adminShare[world],
    stateShare: worlds.stateShare[world],
    strength,
    coverage,
    entryStrength,
    targetCoverage,
    judgments: {
      click: worlds.judgments.click[world],
      validCredentialShare: worlds.judgments.validCredentialShare[world],
      credentialLureShare: worlds.judgments.credentialLureShare[world],
      remoteServiceCredentialShare: worlds.judgments.remoteServiceCredentialShare[world],
    },
  };
};

const meanOf = (column: Float64Array): number => {
  let sum = 0;
  for (const value of column) {
    sum += value;
  }
  return column.length === 0 ? 0 : sum / column.length;
};

const meanColumn = (column: Float64Array): Float64Array => Float64Array.of(meanOf(column));

const meanColumns = (columns: Readonly<Record<string, Float64Array>>): Record<string, Float64Array> =>
  Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, meanColumn(column)]));

/** The point whose every quantity is the mean of its column. */
export const meanPoint = (worlds: RansomwareWorlds, attemptScale: number): RansomwarePoint =>
  pointAt({
    ...worlds,
    size: 1,
    attempts: meanColumn(worlds.attempts),
    magnitude: meanColumn(worlds.magnitude),
    downtimeMagnitude: meanColumn(worlds.downtimeMagnitude),
    encryptedMagnitude: meanColumn(worlds.encryptedMagnitude),
    openShare: meanColumn(worlds.openShare),
    adminShare: meanColumn(worlds.adminShare),
    stateShare: meanColumn(worlds.stateShare),
    judgments: {
      click: meanColumn(worlds.judgments.click),
      validCredentialShare: meanColumn(worlds.judgments.validCredentialShare),
      credentialLureShare: meanColumn(worlds.judgments.credentialLureShare),
      remoteServiceCredentialShare: meanColumn(worlds.judgments.remoteServiceCredentialShare),
    },
    strength: meanColumns(worlds.strength),
    coverage: meanColumns(worlds.coverage),
    entryStrength: meanColumns(worlds.entryStrength),
    targetCoverage: meanColumns(worlds.targetCoverage),
  }, 0, attemptScale);
