import type { DepartureId, RansomwareConstants, RansomwareControlId, RansomwareEngineConfig } from './types';

export const RANSOMWARE_CONTROL_IDS: ReadonlyArray<RansomwareControlId> = ['SEG', 'IDP', 'EDR', 'PAM', 'NGFW', 'PATCH', 'ZTNA', 'MSEG'];

/** The constants the reference model holds; every other key of `RansomwareConstants` is a judgment or a sourced value. */
export const REFERENCE_KEYS: ReadonlyArray<keyof RansomwareConstants> = [
  'containmentShare', 'containmentCostFraction', 'unknownFlawFloor', 'ease', 'strengthL1', 'strengthL2',
  'coverageL1', 'coverageL2', 'coverageL3', 'completeCoverage', 'campaignSize', 'click', 'validCredentialShare', 'credentialLureShare',
  'exploitedFlawPass', 'supplierEntry', 'adminShare', 'kevArrival', 'remediationDays', 'stepShares', 'fixedTechniqueUses',
];

export const RANSOMWARE_CONSTANTS: RansomwareConstants = {
  containmentShare: { kind: 'reference', value: 0.10 },
  containmentCostFraction: { kind: 'reference', value: 0.15 },
  unknownFlawFloor: { kind: 'reference', value: { middle: 0.02, state: 0.036 } },
  ease: { kind: 'reference', value: { middle: 1, state: 0.6 } },
  strengthL1: { kind: 'reference', value: { min: 0.10, likely: 0.25, max: 0.40 } },
  strengthL2: { kind: 'reference', value: { min: 0.25, likely: 0.44, max: 0.60 } },
  strengthL3: { kind: 'judgment', value: { min: 0.60, likely: 0.76, max: 0.88 } },
  coverageL1: { kind: 'reference', value: { min: 0.15, likely: 0.40, max: 0.60 } },
  coverageL2: { kind: 'reference', value: { min: 0.60, likely: 0.70, max: 0.85 } },
  coverageL3: { kind: 'reference', value: { min: 1, likely: 1, max: 1 } },
  completeCoverage: { kind: 'reference', value: { floor: 0.85, shape: 5 } },
  campaignSize: { kind: 'reference', value: 25 },
  click: { kind: 'reference', value: 0.05 },
  validCredentialShare: { kind: 'reference', value: 0.5 },
  credentialLureShare: { kind: 'reference', value: 0.7 },
  exploitedFlawPass: { kind: 'reference', value: 0.9 },
  supplierEntry: { kind: 'reference', value: 0.10 },
  adminShare: { kind: 'reference', value: { min: 0.01, likely: 0.05, max: 0.15 } },
  kevArrival: { kind: 'reference', value: { min: 0.3, likely: 1.0, max: 1.8 } },
  remediationDays: { kind: 'reference', value: { min: 30, likely: 75, max: 180 } },
  /**
   * Judgment read from publications: no source measures a mean window per Patch Management rung. A
   * flaw stays open until its last exposed copy is fixed, so each range is a mean window with its
   * tail, never a median, and a published deadline or median is a floor its rung's mean sits above.
   * - L1, a patch cycle with no deadline (PERT mean 65.8 days): above the median time to fully
   *   remediate a CISA KEV, 38 days in the Verizon 2025 Data Breach Investigations Report and 43 days
   *   in the Verizon 2026 Data Breach Investigations Report, where only 26 % of KEVs were fully
   *   remediated. Its maximum keeps the tail of appliances patched when someone notices: 54 % of
   *   edge device KEVs fully remediated, at a median of 32 days (Verizon 2025 Data Breach
   *   Investigations Report).
   * - L2, deadlines by severity (PERT mean 30.2 days): Essential Eight Maturity Level Two (Australian
   *   Signals Directorate, Essential Eight Maturity Model, November 2023), online services and
   *   internet-facing operating systems within 48 hours when an exploit exists and two weeks
   *   otherwise, other applications and internal operating systems within one month, firmware out of
   *   scope. A deadline is a policy, not a measured time: 64 % of large and 53 % of medium UK
   *   businesses hold a 14-day update policy (DSIT, Cyber Security Breaches Survey 2025).
   * - L3, known exploited flaws first, appliances included (PERT mean 17.3 days): Essential Eight
   *   Maturity Level Three adds firmware and drivers within 48 hours when an exploit exists. Edge
   *   devices, the KEVs organisations prioritise most, were only 54 % fully remediated (Verizon 2025
   *   Data Breach Investigations Report), so even this rung keeps a tail of about two months.
   */
  patchRemediationDays: {
    kind: 'judgment',
    value: {
      L1: { min: 25, likely: 55, max: 150 },
      L2: { min: 7, likely: 21, max: 90 },
      L3: { min: 4, likely: 10, max: 60 },
    },
  },
  stepShares: {
    kind: 'reference',
    value: {
      rights: [{ controlId: 'EDR', share: 0.4 }, { controlId: 'PAM', share: 0.6 }],
      reach: [{ controlId: 'NGFW', share: 0.5 }, { controlId: 'EDR', share: 0.2 }, { controlId: null, share: 0.3 }],
      encrypt: [{ controlId: 'EDR', share: 0.6 }, { controlId: null, share: 0.4 }],
    },
  },
  fixedTechniqueUses: { kind: 'reference', value: { T1190: 18, T1133: 8, T1078: 24, T1566: 16, T1199: 3 } },
  remoteServiceCredentialShare: { kind: 'judgment', value: { min: 0.5, likely: 0.7, max: 0.9 } },
  clickRange: { kind: 'judgment', value: { min: 0.02, likely: 0.05, max: 0.10 } },
  validCredentialShareRange: { kind: 'judgment', value: { min: 0.3, likely: 0.5, max: 0.7 } },
  credentialLureShareRange: { kind: 'judgment', value: { min: 0.5, likely: 0.7, max: 0.9 } },
  driveByEntry: { kind: 'judgment', value: 0.05 },
  supplyChainEntry: { kind: 'judgment', value: 0.05 },
  stateShareSpread: { kind: 'judgment', value: { low: 0.5, high: 1.5 } },
};

const NO_DEPARTURE: Readonly<Record<DepartureId, boolean>> = { splitRemoteEntry: false, firewallOnce: false, judgmentRanges: false, logNormalAttempts: false, stepsFromEdges: false, entrySharesFromTenant: false };

/** Placeholder average posture, the one of the reference model's wizard, until the sourced average posture is frozen. */
const PLACEHOLDER_REFERENCE_POSTURE: RansomwareEngineConfig['referencePosture'] = [
  { id: 'SEG', strengthRung: 'L2', coverageBucket: 'L3' },
  { id: 'IDP', strengthRung: 'L2', coverageBucket: 'L1' },
  { id: 'EDR', strengthRung: 'L2', coverageBucket: 'L2' },
  { id: 'PAM', strengthRung: 'L2', coverageBucket: 'L3' },
  { id: 'NGFW', strengthRung: 'L1', coverageBucket: 'L3' },
];

/** The reference model as it is: every departure off. */
export const REFERENCE_CONFIG: RansomwareEngineConfig = {
  vintage: 'reference',
  constants: RANSOMWARE_CONSTANTS,
  departures: NO_DEPARTURE,
  parameters: { attemptPoint: 'initial-access', uncoveredTechniques: 'spread', stepCombination: 'product' },
  referencePosture: PLACEHOLDER_REFERENCE_POSTURE,
};

/** The proof of concept: every departure on. */
export const POC_CONFIG: RansomwareEngineConfig = {
  vintage: 'poc',
  constants: RANSOMWARE_CONSTANTS,
  departures: { splitRemoteEntry: true, firewallOnce: true, judgmentRanges: true, logNormalAttempts: true, stepsFromEdges: true, entrySharesFromTenant: true },
  parameters: { attemptPoint: 'initial-access', uncoveredTechniques: 'spread', stepCombination: 'product' },
  referencePosture: PLACEHOLDER_REFERENCE_POSTURE,
};
