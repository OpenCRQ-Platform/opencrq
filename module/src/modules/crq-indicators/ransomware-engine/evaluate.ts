import type {
  AppliedControl, AttackerClass, ChainStep, ClassEvaluation, EntryEffectKey, EntryLineId, InitialAccessTechnique, LineEvaluation,
  PointEvaluation, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint,
} from './types';
import { targetedEntry } from './entry-targets';
import { coverageRangeOf, entryColumnKey, entryKeysOf, entryStrengthRangeOf, strengthRangeOf } from './worlds';

interface ChainPass {
  readonly pass: number,
  readonly applied: ReadonlyArray<{ readonly techniqueId: string | null, readonly controlId: string }>,
}

interface EntryLine {
  readonly id: EntryLineId,
  readonly uses: number,
}

const ATTACKER_CLASSES: ReadonlyArray<AttackerClass> = ['middle', 'state'];

const entryLinesOf = (inputs: RansomwareEngineInputs, config: RansomwareEngineConfig): ReadonlyArray<EntryLine> => {
  const uses = config.departures.entrySharesFromTenant ? inputs.techniqueUses : config.constants.fixedTechniqueUses.value;
  const used = (technique: InitialAccessTechnique): number => uses[technique] ?? 0;
  const remote: ReadonlyArray<EntryLine> = config.departures.splitRemoteEntry || config.departures.entryTargets
    ? [{ id: 'T1190', uses: used('T1190') }, { id: 'T1133', uses: used('T1133') }]
    : [{ id: 'T1190+T1133', uses: used('T1190') + used('T1133') }];
  const lines: ReadonlyArray<EntryLine> = [
    ...remote,
    { id: 'T1078', uses: used('T1078') },
    { id: 'T1566', uses: used('T1566') },
    { id: 'T1199', uses: used('T1199') },
    ...(config.parameters.uncoveredTechniques === 'default-entry'
      ? [{ id: 'T1189' as const, uses: used('T1189') }, { id: 'T1195' as const, uses: used('T1195') }]
      : []),
  ];
  return lines.filter((line) => line.uses > 0);
};

/** The pass share of a step read from the rounded shares and the control that stops each. */
const sharedPass = (
  step: ChainStep,
  effect: (controlId: string) => number,
  ease: number,
  config: RansomwareEngineConfig,
): ChainPass => {
  let pass = 0;
  const applied: Array<{ techniqueId: string | null, controlId: string }> = [];
  for (const { controlId, share } of config.constants.stepShares.value[step]) {
    if (controlId === null) {
      pass += share;
      continue;
    }
    pass += share * (1 - effect(controlId) * ease);
    if (effect(controlId) > 0) {
      applied.push({ techniqueId: null, controlId });
    }
  }
  return { pass, applied };
};

/**
 * The pass share of a step read from its techniques, each stopped by the controls holding an edge on
 * it: all of them multiplied, or the strongest alone. PATCH never stops a step, it only shortens the
 * time a flaw stays open, and BKP only lowers the cost of an encryption.
 */
const edgePass = (
  step: ChainStep,
  inputs: RansomwareEngineInputs,
  effect: (controlId: string) => number,
  ease: number,
  combination: RansomwareEngineConfig['parameters']['stepCombination'],
): ChainPass => {
  const applied: Array<{ techniqueId: string | null, controlId: string }> = [];
  let weighted = 0;
  let total = 0;
  for (const technique of inputs.stepTechniques[step]) {
    const preventing = inputs.controls.filter((control) =>
      control.id !== 'PATCH' && control.id !== 'BKP' && control.prevents.includes(technique.techniqueId) && effect(control.id) > 0);
    const kept = combination === 'strongest' && preventing.length > 1
      ? [preventing.reduce((strongest, control) => (effect(control.id) > effect(strongest.id) ? control : strongest))]
      : preventing;
    let pass = 1;
    for (const control of kept) {
      pass *= 1 - effect(control.id) * ease;
      applied.push({ techniqueId: technique.techniqueId, controlId: control.id });
    }
    weighted += technique.weight * pass;
    total += technique.weight;
  }
  return { pass: total === 0 ? 1 : weighted / total, applied };
};

const chainApplied = (step: ChainStep, pass: ChainPass, lineId: EntryLineId): Array<AppliedControl> =>
  pass.applied.map((entry) => ({ step, techniqueId: entry.techniqueId ?? lineId, controlId: entry.controlId }));

/**
 * The chance of each initial access technique to enter and to get to the end of the chain, per
 * attempt, for each attacker class at one point of the drawn quantities. It is also the trace of a
 * world: every step's pass and the controls applied.
 */
export const evaluateAtPoint = (
  point: RansomwarePoint,
  inputs: RansomwareEngineInputs,
  config: RansomwareEngineConfig,
): PointEvaluation => {
  const constants = config.constants;
  const effect = (controlId: string): number => (point.strength[controlId] ?? 0) * (point.coverage[controlId] ?? 0);
  const sourced = config.departures.sourcedEntryStrength;
  /** A control's effect at initial access: its grid cell under `sourcedEntryStrength`, else its common strength. */
  const entryEffect = (controlId: string, key: EntryEffectKey): number => (sourced
    ? (point.entryStrength[entryColumnKey(controlId, key)] ?? point.strength[controlId] ?? 0) * (point.coverage[controlId] ?? 0)
    : effect(controlId));
  const entryLines = entryLinesOf(inputs, config);
  const totalUses = entryLines.reduce((sum, line) => sum + line.uses, 0);
  const containmentShare = constants.containmentShare.value;
  const costFraction = constants.containmentCostFraction.value;
  const { validCredentialShare, credentialLureShare, click } = point.judgments;

  const classes: Array<ClassEvaluation> = [];
  for (const attackerClass of ATTACKER_CLASSES) {
    const share = attackerClass === 'state' ? point.stateShare : 1 - point.stateShare;
    if (share === 0) {
      continue;
    }
    const ease = constants.ease.value[attackerClass];
    const unknownFlaw = constants.unknownFlawFloor.value[attackerClass];
    const stepPass = (step: ChainStep): ChainPass => (
      config.departures.stepsFromEdges || (config.departures.firewallOnce && step === 'reach')
        ? edgePass(step, inputs, effect, ease, config.parameters.stepCombination)
        : sharedPass(step, effect, ease, config)
    );
    const rights = stepPass('rights');
    const reach = stepPass('reach');
    const encrypt = stepPass('encrypt');
    const tail = reach.pass * encrypt.pass * (1 - containmentShare);
    const stops = (controlId: string, key: EntryEffectKey): number => 1 - entryEffect(controlId, key) * ease;
    const adminPass = stops('PAM', 'privileged-credential');
    const credentialIn = (key: EntryEffectKey): number => stops('IDP', key) * (point.adminShare * adminPass + (1 - point.adminShare));
    const credentialEnd = (key: EntryEffectKey): number =>
      stops('IDP', key) * (point.adminShare * adminPass + (1 - point.adminShare) * rights.pass) * tail;
    const open = point.openShare * (1 - (1 - constants.exploitedFlawPass.value) * (1 - unknownFlaw)) + (1 - point.openShare) * unknownFlaw;
    const firewall = stops('NGFW', 'T1190');
    // Awareness only lowers the click under `sourcedEntryStrength`, so the reference model reads none.
    const clicked = sourced ? click * stops('SAT', 'T1566-click') : click;
    const delivered = inputs.people === null
      ? 0
      : stops('SEG', 'T1566-delivery') * (1 - (1 - clicked) ** constants.campaignSize.value);
    const exposed = inputs.exposedTargets.length > 0 ? 1 : 0;
    const phishingCredential = sourced ? 'T1566-credential' : 'T1078';

    const lines: Array<LineEvaluation> = [];
    for (const line of entryLines) {
      const attempts = point.attempts * share * line.uses / totalUses;
      const entryApplied: Array<AppliedControl> = [];
      const note = (controlId: string): void => {
        if (effect(controlId) > 0) {
          entryApplied.push({ step: 'entry', techniqueId: line.id, controlId });
        }
      };
      let enter = 0;
      let encrypted = 0;
      if (config.departures.entryTargets) {
        const targeted = targetedEntry(line.id, { point, inputs, config, ease, open, rightsPass: rights.pass, tail });
        enter = targeted.enter;
        encrypted = targeted.encrypted;
        for (const { controlId } of targeted.controls) {
          if (!entryApplied.some((entry) => entry.controlId === controlId)) {
            entryApplied.push({ step: 'entry', techniqueId: line.id, controlId });
          }
        }
      } else {
        switch (line.id) {
          case 'T1190+T1133':
            note('NGFW');
            enter = exposed * open * firewall;
            encrypted = enter * rights.pass * tail;
            break;
          case 'T1190':
            note('NGFW');
            if (sourced) {
              note('IPS');
            }
            enter = sourced ? exposed * open * firewall * stops('IPS', 'T1190') : exposed * open * firewall;
            encrypted = enter * rights.pass * tail;
            break;
          case 'T1133': {
            note('NGFW');
            note('ZTNA');
            note('IDP');
            note('PAM');
            if (sourced) {
              note('IPS');
            }
            const remoteCredential = point.judgments.remoteServiceCredentialShare;
            if (sourced) {
              const gate = exposed * (1 - effect('NGFW') * ease);
              const flaw = open * stops('ZTNA', 'T1133-flaw') * stops('IPS', 'T1133-flaw');
              const credential = stops('ZTNA', 'T1133-credential');
              enter = gate * ((1 - remoteCredential) * flaw + remoteCredential * credential * credentialIn('T1133-credential'));
              encrypted = gate * ((1 - remoteCredential) * flaw * rights.pass * tail + remoteCredential * credential * credentialEnd('T1133-credential'));
            } else {
              const gate = exposed * firewall * (1 - effect('ZTNA') * ease);
              enter = gate * ((1 - remoteCredential) * open + remoteCredential * credentialIn('T1078'));
              encrypted = gate * ((1 - remoteCredential) * open * rights.pass * tail + remoteCredential * credentialEnd('T1078'));
            }
            break;
          }
          // Judgment: ZTNA is not read here, since it guards remote access, not SaaS or cloud sign-ins.
          case 'T1078':
            note('IDP');
            note('PAM');
            enter = validCredentialShare * credentialIn('T1078');
            encrypted = validCredentialShare * credentialEnd('T1078');
            break;
          case 'T1566':
            note('SEG');
            if (sourced) {
              note('SAT');
            }
            note('IDP');
            note('PAM');
            enter = delivered * (credentialLureShare * credentialIn(phishingCredential) + (1 - credentialLureShare));
            encrypted = delivered * (credentialLureShare * credentialEnd(phishingCredential) + (1 - credentialLureShare) * rights.pass * tail);
            break;
          case 'T1189':
            enter = inputs.people === null ? 0 : constants.driveByEntry.value;
            encrypted = enter * rights.pass * tail;
            break;
          case 'T1195':
            enter = constants.supplyChainEntry.value;
            encrypted = enter * rights.pass * tail;
            break;
          case 'T1199':
            if (sourced) {
              note('IDP');
              note('PAM');
            }
            enter = constants.supplierEntry.value * (sourced ? stops('IDP', 'T1199') * stops('PAM', 'T1199') : 1);
            encrypted = enter * rights.pass * tail;
        }
      }
      const containment = enter * containmentShare;
      lines.push({
        technique: line.id,
        attempts,
        enter,
        rightsPass: rights.pass,
        reachPass: reach.pass,
        encryptPass: encrypt.pass,
        containment,
        encrypted,
        loss: attempts * (encrypted * point.encryptedMagnitude + containment * costFraction * point.magnitude),
        applied: [
          ...entryApplied,
          ...chainApplied('rights', rights, line.id),
          ...chainApplied('reach', reach, line.id),
          ...chainApplied('encrypt', encrypt, line.id),
        ],
      });
    }
    classes.push({
      attackerClass,
      share,
      lines,
      ale: lines.reduce((sum, line) => sum + line.loss, 0),
      lef: lines.reduce((sum, line) => sum + line.attempts * line.encrypted, 0),
    });
  }
  return {
    classes,
    attempts: classes.reduce((sum, entry) => sum + entry.lines.reduce((inner, line) => inner + line.attempts, 0), 0),
    ale: classes.reduce((sum, entry) => sum + entry.ale, 0),
    lef: classes.reduce((sum, entry) => sum + entry.lef, 0),
  };
};

const likelyJudgments = (config: RansomwareEngineConfig): RansomwarePoint['judgments'] => {
  const { constants, departures } = config;
  return {
    click: departures.judgmentRanges ? constants.clickRange.value.likely : constants.click.value,
    validCredentialShare: departures.judgmentRanges ? constants.validCredentialShareRange.value.likely : constants.validCredentialShare.value,
    credentialLureShare: departures.judgmentRanges ? constants.credentialLureShareRange.value.likely : constants.credentialLureShare.value,
    remoteServiceCredentialShare: constants.remoteServiceCredentialShare.value.likely,
  };
};

/**
 * The chance an attempt enters, over the mixture of techniques and attacker classes, on the
 * reference posture's central point. It is computed, never typed: the tenant's own controls play no
 * part, so what a catalogue attempt stands for does not move with the posture being priced.
 */
export const referenceEntryChanceOf = (inputs: RansomwareEngineInputs, config: RansomwareEngineConfig): number => {
  const { constants } = config;
  const strength: Record<string, number> = {};
  const coverage: Record<string, number> = {};
  const entryStrength: Record<string, number> = {};
  for (const control of config.referencePosture) {
    strength[control.id] = strengthRangeOf(constants, control.strengthRung).likely;
    coverage[control.id] = coverageRangeOf(constants, control.coverageBucket).likely;
    for (const key of entryKeysOf(constants, control.id)) {
      entryStrength[entryColumnKey(control.id, key)] = entryStrengthRangeOf(constants, control.id, key, control.strengthRung).likely;
    }
  }
  const evaluation = evaluateAtPoint({
    attempts: 1,
    magnitude: 1,
    encryptedMagnitude: 1,
    openShare: 1 - Math.exp(-(constants.kevArrival.value.likely * constants.remediationDays.value.likely) / 365),
    adminShare: constants.adminShare.value.likely,
    stateShare: inputs.stateShare.likely,
    strength,
    coverage,
    entryStrength,
    targetCoverage: {},
    judgments: likelyJudgments(config),
  }, inputs, config);
  const lines = evaluation.classes.flatMap((entry) => entry.lines);
  const attempts = lines.reduce((sum, line) => sum + line.attempts, 0);
  return attempts === 0 ? 0 : lines.reduce((sum, line) => sum + line.attempts * line.enter, 0) / attempts;
};

/** What one attempt of the catalogue stands for: its drawn count is multiplied by this before it is spread over the techniques. */
export const attemptScaleOf = (inputs: RansomwareEngineInputs, config: RansomwareEngineConfig): number => {
  if (config.parameters.attemptPoint === 'initial-access') {
    return 1;
  }
  const chance = referenceEntryChanceOf(inputs, config);
  return chance > 0 ? 1 / chance : 1;
};
