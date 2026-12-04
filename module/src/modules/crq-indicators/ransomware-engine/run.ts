import type {
  AttackerClass, EntryLineId, RansomwareEngineConfig, RansomwareEngineInputs, RansomwareEngineResult, RansomwarePlanRequest, TechniqueBreakdown,
} from './types';
import { ANNUAL_LOSS_YEARS_PER_WORLD, sampleAnnualLosses } from '../engine/annual-loss';
import { spreadOf } from '../engine/engine-run';
import { attemptScaleOf, evaluateAtPoint } from './evaluate';
import { entryContributions } from './contributions';
import { priceLevers, pricePlan } from './levers';
import { patchOperatingEffectivenessOf } from './patch-delays';
import { drawWorlds, meanPoint, pointAt } from './worlds';

interface LineTotals {
  attempts: number,
  entered: number,
  rights: number,
  reach: number,
  encrypt: number,
  contained: number,
  encrypted: number,
  ale: number,
}

interface ClassTotals {
  share: number,
  attempts: number,
  lef: number,
  ale: number,
}

const emptyLine = (): LineTotals => ({ attempts: 0, entered: 0, rights: 0, reach: 0, encrypt: 0, contained: 0, encrypted: 0, ale: 0 });

/** Prices the year of every world, and what it holds by technique and by attacker class. */
export const runRansomwareEngine = (
  inputs: RansomwareEngineInputs,
  config: RansomwareEngineConfig,
  { worlds: size, seed, plans = [] }: { worlds: number, seed: string, plans?: ReadonlyArray<RansomwarePlanRequest> },
): RansomwareEngineResult => {
  const worlds = drawWorlds(inputs, config, size, seed);
  const scale = attemptScaleOf(inputs, config);
  const ale = new Float64Array(size);
  const lef = new Float64Array(size);
  const success = new Float64Array(size);
  const encryptionRates = new Float64Array(size);
  const containmentRates = new Float64Array(size);
  const lines = new Map<EntryLineId, LineTotals>();
  const classes = new Map<AttackerClass, ClassTotals>([
    ['middle', { share: 0, attempts: 0, lef: 0, ale: 0 }],
    ['state', { share: 0, attempts: 0, lef: 0, ale: 0 }],
  ]);
  let attempts = 0;
  let entered = 0;
  let contained = 0;
  let encrypted = 0;

  for (let world = 0; world < size; world += 1) {
    const evaluation = evaluateAtPoint(pointAt(worlds, world, scale), inputs, config);
    ale[world] = evaluation.ale;
    lef[world] = evaluation.lef;
    success[world] = worlds.attempts[world] === 0 ? 0 : evaluation.lef / worlds.attempts[world];
    for (const entry of evaluation.classes) {
      const total = classes.get(entry.attackerClass);
      if (total === undefined) {
        continue;
      }
      total.share += entry.share;
      total.lef += entry.lef;
      total.ale += entry.ale;
      for (const line of entry.lines) {
        const row = lines.get(line.technique) ?? emptyLine();
        lines.set(line.technique, row);
        const weight = line.attempts;
        total.attempts += weight;
        attempts += weight;
        entered += weight * line.enter;
        contained += weight * line.containment;
        encrypted += weight * line.encrypted;
        encryptionRates[world] += weight * line.encrypted;
        containmentRates[world] += weight * line.containment;
        row.attempts += weight;
        row.entered += weight * line.enter;
        row.rights += weight * line.rightsPass;
        row.reach += weight * line.reachPass;
        row.encrypt += weight * line.encryptPass;
        row.contained += weight * line.containment;
        row.encrypted += weight * line.encrypted;
        row.ale += line.loss;
      }
    }
  }

  const patchRung = inputs.controls.find((control) => control.id === 'PATCH')?.strengthRung;
  const delays = config.departures.patchMeasuredDelays ? inputs.patchDelays : undefined;

  const ratio = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole);
  const byTechnique: Array<TechniqueBreakdown> = [...lines].map(([technique, row]) => ({
    technique,
    attempts: row.attempts / size,
    enter: ratio(row.entered, row.attempts),
    rightsPass: ratio(row.rights, row.attempts),
    reachPass: ratio(row.reach, row.attempts),
    encryptPass: ratio(row.encrypt, row.attempts),
    contained: ratio(row.contained, row.attempts),
    encrypted: ratio(row.encrypted, row.attempts),
    aleMean: row.ale / size,
    successfulEntryShare: ratio(row.entered, entered),
  }));

  const contributions = entryContributions(meanPoint(worlds, scale), inputs, config);

  return {
    worlds: size,
    ale: spreadOf(ale),
    lef: spreadOf(lef),
    successPerAttempt: spreadOf(success),
    magnitude: spreadOf(worlds.encryptedMagnitude),
    outcomes: {
      notEntered: ratio(attempts - entered, attempts),
      stoppedInChain: ratio(entered - contained - encrypted, attempts),
      contained: ratio(contained, attempts),
      encrypted: ratio(encrypted, attempts),
    },
    byTechnique,
    byClass: [...classes].map(([attackerClass, total]) => ({
      attackerClass,
      share: total.share / size,
      successPerAttempt: ratio(total.lef, total.attempts),
      aleMean: total.ale / size,
    })),
    annualLoss: sampleAnnualLosses({
      streams: [
        { rates: encryptionRates, pricedFraction: 1, lossEvent: true, magnitudes: worlds.encryptedMagnitude },
        { rates: containmentRates, pricedFraction: config.constants.containmentCostFraction.value, lossEvent: false },
      ],
      magnitudes: worlds.magnitude,
      yearsPerWorld: ANNUAL_LOSS_YEARS_PER_WORLD,
      seed,
    }),
    levers: priceLevers(inputs, config, worlds, ale, contributions),
    entryContributions: contributions,
    plans: plans.map(({ planId, upgrades }) => ({ planId, ...pricePlan(inputs, config, worlds, ale, upgrades) })),
    patchOperatingEffectiveness: delays === undefined || patchRung === undefined ? null : patchOperatingEffectivenessOf(delays, patchRung, config.constants),
    patchConfidence: delays === undefined ? 0 : delays.closedDays.length + delays.openAgesDays.length,
  };
};
