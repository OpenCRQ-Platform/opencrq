import type { RansomwareEngineInputs, RansomwarePoint } from './types';

/** Step techniques built to give the reference model's rounded shares: 40/60, 50/20/30 and 60/40, with the controls' edges below. */
export const REFERENCE_STEP_TECHNIQUES: RansomwareEngineInputs['stepTechniques'] = {
  rights: [{ techniqueId: 'rights-a', weight: 0.4 }, { techniqueId: 'rights-b', weight: 0.6 }],
  reach: [{ techniqueId: 'reach-a', weight: 0.5 }, { techniqueId: 'reach-b', weight: 0.2 }, { techniqueId: 'reach-c', weight: 0.3 }],
  encrypt: [{ techniqueId: 'encrypt-a', weight: 0.6 }, { techniqueId: 'encrypt-b', weight: 0.4 }],
};

/** The wizard stage of the reference model: the declared posture, its central point and the fixed mixture of initial access techniques. */
export const REFERENCE_WIZARD_INPUTS: RansomwareEngineInputs = {
  attemptsPerYear: { min: 0.04, likely: 0.085, max: 0.18 },
  lossPerEncryption: [{ min: 1_000_000, likely: 1_000_000, max: 1_000_000 }],
  people: { low: 251, high: 1000 },
  exposedTargets: ['remote-access', 'exposed-servers'],
  controls: [
    { id: 'SEG', strengthRung: 'L2', coverageBucket: 'L3', prevents: [] },
    { id: 'IDP', strengthRung: 'L2', coverageBucket: 'L1', prevents: [] },
    { id: 'EDR', strengthRung: 'L2', coverageBucket: 'L2', prevents: ['rights-a', 'reach-b', 'encrypt-a'] },
    { id: 'PAM', strengthRung: 'L2', coverageBucket: 'L3', prevents: ['rights-b'] },
    { id: 'NGFW', strengthRung: 'L1', coverageBucket: 'L3', prevents: ['reach-a'] },
  ],
  techniqueUses: { T1190: 18, T1133: 8, T1078: 24, T1566: 16, T1199: 3 },
  stepTechniques: REFERENCE_STEP_TECHNIQUES,
  stateShare: { min: 0.15, likely: 0.40, max: 0.60 },
};

export const REFERENCE_WIZARD_POINT: RansomwarePoint = {
  attempts: 0.085,
  magnitude: 1_000_000,
  encryptedMagnitude: 1_000_000,
  openShare: 1 - Math.exp(-(1.0 * 75) / 365),
  adminShare: 0.05,
  stateShare: 0.40,
  strength: { SEG: 0.44, IDP: 0.44, EDR: 0.44, PAM: 0.44, NGFW: 0.25 },
  coverage: { SEG: 1, IDP: 0.4, EDR: 0.7, PAM: 1, NGFW: 1 },
  entryStrength: {},
  targetCoverage: {},
  judgments: { click: 0.05, validCredentialShare: 0.5, credentialLureShare: 0.7, remoteServiceCredentialShare: 0.7 },
};

export const REFERENCE_WIZARD = { inputs: REFERENCE_WIZARD_INPUTS, point: REFERENCE_WIZARD_POINT };
