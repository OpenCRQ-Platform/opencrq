import type { DepartureId, EntryEffectKey, EntryTarget, RansomwareConstants, RansomwareControlId, RansomwareEngineConfig } from './types';

export const RANSOMWARE_CONTROL_IDS: ReadonlyArray<RansomwareControlId> = ['SEG', 'IDP', 'EDR', 'PAM', 'NGFW', 'PATCH', 'ZTNA', 'MSEG', 'SAT', 'IPS', 'WAF', 'BKP'];

export const ENTRY_EFFECT_KEYS: ReadonlyArray<EntryEffectKey> = [
  'T1566-delivery', 'T1566-click', 'T1566-credential', 'T1078', 'T1133-credential', 'T1133-flaw', 'T1190', 'T1199', 'privileged-credential',
];

export const ENTRY_TARGET_IDS: ReadonlyArray<EntryTarget> = [
  'mailboxes', 'employee-accounts', 'privileged-accounts', 'remote-access', 'exposed-web-apps', 'exposed-servers', 'supplier-accounts',
];

/**
 * What each entry technique lands on, which declared kinds expose it and the controls that act there.
 * An exposed server also stands for remote access, exposed remote desktop being a remote service.
 */
export const ENTRY_TARGETS: Readonly<Record<EntryTarget, {
  readonly techniques: ReadonlyArray<string>,
  readonly exposedBy: ReadonlyArray<string> | null,
  readonly controls: ReadonlyArray<RansomwareControlId>,
}>> = {
  'mailboxes': { techniques: ['T1566'], exposedBy: null, controls: ['SEG', 'SAT'] },
  'employee-accounts': { techniques: ['T1078', 'T1566'], exposedBy: null, controls: ['IDP'] },
  'privileged-accounts': { techniques: ['T1078', 'T1566', 'T1133'], exposedBy: null, controls: ['IDP', 'PAM'] },
  'remote-access': { techniques: ['T1133'], exposedBy: ['network_devices', 'servers'], controls: ['IDP', 'ZTNA', 'IPS', 'PATCH'] },
  'exposed-web-apps': { techniques: ['T1190'], exposedBy: ['web_applications'], controls: ['WAF', 'PATCH'] },
  'exposed-servers': { techniques: ['T1190'], exposedBy: ['servers', 'containers', 'cloud_resources', 'ai_systems'], controls: ['IPS', 'PATCH'] },
  'supplier-accounts': { techniques: ['T1199'], exposedBy: null, controls: ['IDP', 'PAM'] },
};

export const isRansomwareControlId = (id: string): id is RansomwareControlId => (RANSOMWARE_CONTROL_IDS as ReadonlyArray<string>).includes(id);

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
   * Judgment: no source measures a mean window per Patch Management rung. A flaw stays open until its
   * last exposed copy is fixed, so each range is a mean window with its tail, never a median, and a
   * published deadline is a floor its rung's mean sits above.
   * - L1, a patch cycle with no deadline (PERT mean 65.8 days): a long tail of appliances patched when
   *   someone notices.
   * - L2, deadlines by severity (PERT mean 30.2 days): Essential Eight Maturity Level Two (Australian
   *   Signals Directorate, Essential Eight Maturity Model, November 2023), online services and
   *   internet-facing operating systems within 48 hours when an exploit exists and two weeks
   *   otherwise, other applications and internal operating systems within one month, firmware out of
   *   scope. A deadline is a policy, not a measured time: 64 % of large and 53 % of medium UK
   *   businesses hold a 14-day update policy (DSIT, Cyber Security Breaches Survey 2025).
   * - L3, known exploited flaws first, appliances included (PERT mean 17.3 days): Essential Eight
   *   Maturity Level Three adds firmware and drivers within 48 hours when an exploit exists;
   *   appliances keep a tail of about two months.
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
  /**
   * The share of attempts a control stops on one entry key, per rung. A `sourced` cell converts a
   * published measure and names it in `sources`; a `judgment` cell rests on the reasoning below.
   * - IDP: multi-factor stops 98.6 % of sign-ins with a leaked password, 0.97 to 1.66 % failing per
   *   method (Meyer et al. 2023, CC BY 4.0); only phishing-resistant factors resist a relayed code
   *   (CISA, Implementing Phishing-Resistant MFA, 2022; NIST SP 800-63B-4).
   * - SEG: judgment, a filtering generation stops most commodity delivery and a tuned one nearly all.
   * - SAT: judgment, training lowers the click rate little and unevenly, so the ranges stay wide.
   * - IPS and NGFW: judgments; without TLS inspection an exploit over HTTPS passes unseen (NSA,
   *   Managing Risk from TLS Inspection, 2019), so only the top IPS rung reads high.
   * - WAF: share of attack payloads blocked by a rule set in its default and tuned modes (Montaruli
   *   et al. 2023, CC BY-SA 4.0); L3 is a judgment.
   * - ZTNA: the credential leg at L2 reads multi-factor as above; its flaw leg, the appliance
   *   itself being exploited, is a judgment.
   * - PAM, and IDP and PAM on trusted relationships: judgments.
   */
  entryStrength: {
    kind: 'sourced',
    value: {
      IDP: {
        T1078: {
          L1: { range: { min: 0.85, likely: 0.95, max: 0.985 }, kind: 'sourced', sourceKey: 'IDP/T1078/L1', sources: ['meyer-2023-mfa'] },
          L2: { range: { min: 0.96, likely: 0.985, max: 0.995 }, kind: 'sourced', sourceKey: 'IDP/T1078/L2', sources: ['meyer-2023-mfa'] },
          L3: { range: { min: 0.98, likely: 0.995, max: 0.999 }, kind: 'sourced', sourceKey: 'IDP/T1078/L3', sources: ['meyer-2023-mfa', 'nist-800-63b-4'] },
        },
        'T1566-credential': {
          L1: { range: { min: 0.25, likely: 0.4, max: 0.55 }, kind: 'sourced', sourceKey: 'IDP/T1566-credential/L1', sources: ['meyer-2023-mfa', 'cisa-2022-phishing-resistant-mfa'] },
          L2: { range: { min: 0.35, likely: 0.5, max: 0.65 }, kind: 'sourced', sourceKey: 'IDP/T1566-credential/L2', sources: ['meyer-2023-mfa', 'cisa-2022-phishing-resistant-mfa'] },
          L3: { range: { min: 0.9, likely: 0.97, max: 0.995 }, kind: 'sourced', sourceKey: 'IDP/T1566-credential/L3', sources: ['cisa-2022-phishing-resistant-mfa', 'nist-800-63b-4'] },
        },
        'T1133-credential': {
          L1: { range: { min: 0.8, likely: 0.93, max: 0.98 }, kind: 'sourced', sourceKey: 'IDP/T1133-credential/L1', sources: ['meyer-2023-mfa'] },
          L2: { range: { min: 0.94, likely: 0.98, max: 0.995 }, kind: 'sourced', sourceKey: 'IDP/T1133-credential/L2', sources: ['meyer-2023-mfa'] },
          L3: { range: { min: 0.97, likely: 0.99, max: 0.999 }, kind: 'sourced', sourceKey: 'IDP/T1133-credential/L3', sources: ['meyer-2023-mfa', 'nist-800-63b-4'] },
        },
        T1199: {
          L1: { range: { min: 0.35, likely: 0.55, max: 0.75 }, kind: 'judgment', sourceKey: 'IDP/T1199/L1' },
          L2: { range: { min: 0.45, likely: 0.65, max: 0.8 }, kind: 'judgment', sourceKey: 'IDP/T1199/L2' },
          L3: { range: { min: 0.55, likely: 0.75, max: 0.88 }, kind: 'judgment', sourceKey: 'IDP/T1199/L3' },
        },
      },
      PAM: {
        'privileged-credential': {
          L1: { range: { min: 0.25, likely: 0.45, max: 0.65 }, kind: 'judgment', sourceKey: 'PAM/privileged-credential/L1' },
          L2: { range: { min: 0.55, likely: 0.75, max: 0.88 }, kind: 'judgment', sourceKey: 'PAM/privileged-credential/L2' },
          L3: { range: { min: 0.75, likely: 0.88, max: 0.95 }, kind: 'judgment', sourceKey: 'PAM/privileged-credential/L3' },
        },
        T1199: {
          L1: { range: { min: 0.15, likely: 0.3, max: 0.5 }, kind: 'judgment', sourceKey: 'PAM/T1199/L1' },
          L2: { range: { min: 0.45, likely: 0.65, max: 0.8 }, kind: 'judgment', sourceKey: 'PAM/T1199/L2' },
          L3: { range: { min: 0.6, likely: 0.78, max: 0.9 }, kind: 'judgment', sourceKey: 'PAM/T1199/L3' },
        },
      },
      SEG: {
        'T1566-delivery': {
          L1: { range: { min: 0.4, likely: 0.75, max: 0.95 }, kind: 'judgment', sourceKey: 'SEG/T1566-delivery/L1' },
          L2: { range: { min: 0.85, likely: 0.93, max: 0.99 }, kind: 'judgment', sourceKey: 'SEG/T1566-delivery/L2' },
          L3: { range: { min: 0.92, likely: 0.97, max: 0.995 }, kind: 'judgment', sourceKey: 'SEG/T1566-delivery/L3' },
        },
      },
      WAF: {
        T1190: {
          L1: { range: { min: 0.25, likely: 0.45, max: 0.65 }, kind: 'sourced', sourceKey: 'WAF/T1190/L1', sources: ['montaruli-2023-waf'] },
          L2: { range: { min: 0.45, likely: 0.65, max: 0.8 }, kind: 'sourced', sourceKey: 'WAF/T1190/L2', sources: ['montaruli-2023-waf'] },
          L3: { range: { min: 0.55, likely: 0.72, max: 0.85 }, kind: 'judgment', sourceKey: 'WAF/T1190/L3' },
        },
      },
      NGFW: {
        T1190: {
          L1: { range: { min: 0, likely: 0.03, max: 0.1 }, kind: 'judgment', sourceKey: 'NGFW/T1190/L1' },
          L2: { range: { min: 0.03, likely: 0.1, max: 0.25 }, kind: 'judgment', sourceKey: 'NGFW/T1190/L2' },
          L3: { range: { min: 0.03, likely: 0.12, max: 0.3 }, kind: 'judgment', sourceKey: 'NGFW/T1190/L3' },
        },
      },
      ZTNA: {
        'T1133-credential': {
          L1: { range: { min: 0.05, likely: 0.15, max: 0.3 }, kind: 'judgment', sourceKey: 'ZTNA/T1133-credential/L1' },
          L2: { range: { min: 0.7, likely: 0.85, max: 0.95 }, kind: 'sourced', sourceKey: 'ZTNA/T1133-credential/L2', sources: ['meyer-2023-mfa'] },
          L3: { range: { min: 0.88, likely: 0.95, max: 0.99 }, kind: 'judgment', sourceKey: 'ZTNA/T1133-credential/L3' },
        },
        'T1133-flaw': {
          L1: { range: { min: 0, likely: 0.05, max: 0.15 }, kind: 'judgment', sourceKey: 'ZTNA/T1133-flaw/L1' },
          L2: { range: { min: 0.05, likely: 0.15, max: 0.5 }, kind: 'judgment', sourceKey: 'ZTNA/T1133-flaw/L2' },
          L3: { range: { min: 0.1, likely: 0.25, max: 0.6 }, kind: 'judgment', sourceKey: 'ZTNA/T1133-flaw/L3' },
        },
      },
      SAT: {
        'T1566-click': {
          L1: { range: { min: 0, likely: 0.03, max: 0.15 }, kind: 'judgment', sourceKey: 'SAT/T1566-click/L1' },
          L2: { range: { min: 0, likely: 0.1, max: 0.25 }, kind: 'judgment', sourceKey: 'SAT/T1566-click/L2' },
          L3: { range: { min: 0.05, likely: 0.15, max: 0.3 }, kind: 'judgment', sourceKey: 'SAT/T1566-click/L3' },
        },
      },
      IPS: {
        T1190: {
          L1: { range: { min: 0.02, likely: 0.1, max: 0.25 }, kind: 'judgment', sourceKey: 'IPS/T1190/L1', sources: ['nsa-2019-tls-inspection'] },
          L2: { range: { min: 0.05, likely: 0.18, max: 0.35 }, kind: 'judgment', sourceKey: 'IPS/T1190/L2', sources: ['nsa-2019-tls-inspection'] },
          L3: { range: { min: 0.3, likely: 0.55, max: 0.8 }, kind: 'judgment', sourceKey: 'IPS/T1190/L3', sources: ['nsa-2019-tls-inspection'] },
        },
        'T1133-flaw': {
          L1: { range: { min: 0, likely: 0.05, max: 0.15 }, kind: 'judgment', sourceKey: 'IPS/T1133-flaw/L1', sources: ['nsa-2019-tls-inspection'] },
          L2: { range: { min: 0.05, likely: 0.25, max: 0.45 }, kind: 'judgment', sourceKey: 'IPS/T1133-flaw/L2', sources: ['nsa-2019-tls-inspection'] },
          L3: { range: { min: 0.2, likely: 0.4, max: 0.65 }, kind: 'judgment', sourceKey: 'IPS/T1133-flaw/L3', sources: ['nsa-2019-tls-inspection'] },
        },
      },
    },
  },
  /**
   * Judgment: web applications are read as the larger part of the exploited exposed services, and
   * VPN and edge devices, read as the exposed servers' part, as the smaller.
   */
  exploitedWebAppShare: { kind: 'judgment', value: 0.66 },
  /**
   * Judgment: below twenty fixed flaws, the tenth and ninetieth percentiles rest on two flaws each,
   * too few to replace a rung's range.
   */
  patchMeasuredMinCves: { kind: 'judgment', value: 20 },
  /**
   * The share of an encryption restored from backups per rung. The declared downtime already assumes
   * intact backups, so it is the restored case and Backup only acts on the share that does not restore.
   * - L0, none or backups an attacker controls.
   * - L1, regular backups administered apart from the domain: a compromised backup admin can still
   *   destroy them, so about half survive.
   * - L2, adds immutable copies, which a compromised backup admin cannot destroy.
   * - L3, adds an offline or isolated copy (CISA and MS-ISAC, #StopRansomware Guide, October 2023;
   *   NCSC, Offline backups in an online world): a small uplift over immutable.
   */
  backupRestoredShare: {
    kind: 'judgment',
    value: {
      L0: { range: { min: 0.05, likely: 0.2, max: 0.4 }, kind: 'judgment', sourceKey: 'BKP/recovery/L0' },
      L1: { range: { min: 0.4, likely: 0.55, max: 0.7 }, kind: 'judgment', sourceKey: 'BKP/recovery/L1' },
      L2: { range: { min: 0.7, likely: 0.85, max: 0.95 }, kind: 'judgment', sourceKey: 'BKP/recovery/L2' },
      L3: { range: { min: 0.8, likely: 0.9, max: 0.97 }, kind: 'judgment', sourceKey: 'BKP/recovery/L3', sources: ['cisa-msisac-2023-stopransomware', 'ncsc-offline-backups'] },
    },
  },
  /**
   * Judgment: the inverse of the recovery time with usable backups relative to compromised ones.
   * Likely is about 1 / 0.33, with bounds from 1 / 0.65 and 1 / 0.125.
   */
  unrestoredDowntimeRatio: {
    kind: 'judgment',
    value: { range: { min: 1.5, likely: 3, max: 8 }, kind: 'judgment', sourceKey: 'BKP/unrestored-downtime-ratio' },
  },
};

const NO_DEPARTURE: Readonly<Record<DepartureId, boolean>> = { splitRemoteEntry: false, firewallOnce: false, judgmentRanges: false, logNormalAttempts: false, stepsFromEdges: false, entrySharesFromTenant: false, sourcedEntryStrength: false, entryTargets: false, patchMeasuredDelays: false, recoveryFromBackups: false };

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
  departures: { splitRemoteEntry: true, firewallOnce: true, judgmentRanges: true, logNormalAttempts: true, stepsFromEdges: true, entrySharesFromTenant: true, sourcedEntryStrength: true, entryTargets: true, patchMeasuredDelays: true, recoveryFromBackups: true },
  parameters: { attemptPoint: 'initial-access', uncoveredTechniques: 'spread', stepCombination: 'product' },
  referencePosture: PLACEHOLDER_REFERENCE_POSTURE,
};
