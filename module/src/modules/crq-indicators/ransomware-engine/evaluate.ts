import type {
  AppliedControl, AttackerClass, ChainStep, ClassEvaluation, EntryLineId, InitialAccessTechnique, LineEvaluation,
  PointEvaluation, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint,
} from './types';
import { coverageRangeOf, strengthRangeOf } from './worlds';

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
  const remote: ReadonlyArray<EntryLine> = config.departures.splitRemoteEntry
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
 * time a flaw stays open.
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
      control.id !== 'PATCH' && control.prevents.includes(technique.techniqueId) && effect(control.id) > 0);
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
    const mfa = 1 - effect('IDP') * ease;
    const adminPass = 1 - effect('PAM') * ease;
    const credentialIn = mfa * (point.adminShare * adminPass + (1 - point.adminShare));
    const credentialEnd = mfa * (point.adminShare * adminPass + (1 - point.adminShare) * rights.pass) * tail;
    const open = point.openShare * (1 - (1 - constants.exploitedFlawPass.value) * (1 - unknownFlaw)) + (1 - point.openShare) * unknownFlaw;
    const firewall = 1 - effect('NGFW') * ease;
    const delivered = inputs.people === null
      ? 0
      : (1 - effect('SEG') * ease) * (1 - (1 - click) ** constants.campaignSize.value);
    const exposed = inputs.exposedLines > 0 ? 1 : 0;

    const lines: Array<LineEvaluation> = [];
    for (const line of entryLines) {
      const attempts = point.attempts * share * line.uses / totalUses;
      const entryApplied: Array<AppliedControl> = [];
      const note = (controlId: string): void => {
        if (effect(controlId) > 0) {
          entryApplied.push({ step: 'entry', techniqueId: line.id, controlId });
        }
      };
      let enter: number;
      let encrypted: number;
      switch (line.id) {
        case 'T1190+T1133':
          note('NGFW');
          enter = exposed * open * firewall;
          encrypted = enter * rights.pass * tail;
          break;
        case 'T1190':
          note('NGFW');
          enter = exposed * open * firewall;
          encrypted = enter * rights.pass * tail;
          break;
        case 'T1133': {
          note('NGFW');
          note('ZTNA');
          note('IDP');
          note('PAM');
          const remoteCredential = point.judgments.remoteServiceCredentialShare;
          const gate = exposed * firewall * (1 - effect('ZTNA') * ease);
          enter = gate * ((1 - remoteCredential) * open + remoteCredential * credentialIn);
          encrypted = gate * ((1 - remoteCredential) * open * rights.pass * tail + remoteCredential * credentialEnd);
          break;
        }
        // Judgment: ZTNA is not read here, since it guards remote access, not SaaS or cloud sign-ins.
        case 'T1078':
          note('IDP');
          note('PAM');
          enter = validCredentialShare * credentialIn;
          encrypted = validCredentialShare * credentialEnd;
          break;
        case 'T1566':
          note('SEG');
          note('IDP');
          note('PAM');
          enter = delivered * (credentialLureShare * credentialIn + (1 - credentialLureShare));
          encrypted = delivered * (credentialLureShare * credentialEnd + (1 - credentialLureShare) * rights.pass * tail);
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
          enter = constants.supplierEntry.value;
          encrypted = enter * rights.pass * tail;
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
        loss: attempts * (encrypted * point.magnitude + containment * costFraction * point.magnitude),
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
  for (const control of config.referencePosture) {
    strength[control.id] = strengthRangeOf(constants, control.strengthRung).likely;
    coverage[control.id] = coverageRangeOf(constants, control.coverageBucket).likely;
  }
  const evaluation = evaluateAtPoint({
    attempts: 1,
    magnitude: 1,
    openShare: 1 - Math.exp(-(constants.kevArrival.value.likely * constants.remediationDays.value.likely) / 365),
    adminShare: constants.adminShare.value.likely,
    stateShare: inputs.stateShare.likely,
    strength,
    coverage,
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
