import type { CriterionInheritance, SecurityCriterion } from '../../asset-dependencies/link-roles';
import type { ScenarioProposal } from './attack-paths-data';
import { HARVEST_STEP } from '../../crq-indicators/engine/attack-walk';
import {
  AttackOutcome_DataBreachResale,
  AttackOutcome_DataTheftExtortion,
  AttackOutcome_DestructiveAttack,
  AttackOutcome_Espionage,
  AttackOutcome_FinancialFraudFundsTheft,
  AttackOutcome_HarvestNowDecryptLater,
  AttackOutcome_Ransomware,
  AttackOutcome_ServiceDisruption,
} from './attack-outcomes-ids';

/**
 * The attack-outcome catalog, the single source reseeded into every tenant on boot.
 *
 * `name` is a label only: it can be edited freely and reseeded, nothing anywhere resolves a row by
 * it. The ids live in `attack-outcomes-ids.ts` and must never be regenerated.
 *
 * User-facing estimation guidance belongs in the frontend translation catalogs, not here, because
 * the backend never translates.
 */

/**
 * The single tactic whose success realizes an outcome. Data outcomes end on exfiltration (gathered
 * data required), disruption outcomes on impact (deep access suffices). Adding an outcome means
 * declaring its terminal here, never editing the walk's prerequisites table.
 */
export type TerminalTacticExternalId = 'TA0010' | 'TA0040';

/**
 * What realizes an outcome: a terminal tactic, or a harvest, a set of techniques whatever their tactic
 * taken from a foothold alone, for an objective no tactic fits.
 */
export type TerminalStep =
  | { readonly tacticExternalId: TerminalTacticExternalId }
  | { readonly harvestTechniqueExternalIds: ReadonlyArray<string> };

/** What the `terminal_tactic` column stores: the terminal tactic, or the harvest step. */
export type TerminalStepKey = TerminalTacticExternalId | typeof HARVEST_STEP;

export const terminalStepKeyOf = (step: TerminalStep): TerminalStepKey =>
  ('tacticExternalId' in step ? step.tacticExternalId : HARVEST_STEP);

/** The techniques a harvest step plays, empty for a terminal tactic. */
export const harvestTechniquesOf = (step: TerminalStep): ReadonlyArray<string> =>
  ('harvestTechniqueExternalIds' in step ? step.harvestTechniqueExternalIds : []);

export type CriteriaReached = Record<SecurityCriterion, CriterionInheritance>;

/** Why an outcome reads another's frequency: the frontend translates on the key. */
export const BORROWED_FREQUENCY_REASONS = ['undetected_harvest'] as const;
export type BorrowedFrequencyReason = (typeof BORROWED_FREQUENCY_REASONS)[number];

export interface BorrowedFrequency {
  /** The catalogue outcome whose frequency the risk scope reads in its place. */
  readonly outcomeId: string,
  readonly reason: BorrowedFrequencyReason,
}

/** Every non-revoked technique and sub-technique of the exfiltration tactic, TA0010. */
const EXFILTRATION_TECHNIQUES: ReadonlyArray<string> = [
  'T1011', 'T1011.001', 'T1020', 'T1020.001', 'T1029', 'T1030', 'T1041', 'T1048',
  'T1048.001', 'T1048.002', 'T1048.003', 'T1052', 'T1052.001', 'T1537', 'T1567', 'T1567.001',
  'T1567.002', 'T1567.003', 'T1567.004', 'T1700',
];

/** Every non-revoked technique and sub-technique of the impact tactic, TA0040. */
const IMPACT_TECHNIQUES: ReadonlyArray<string> = [
  'T1485', 'T1485.001', 'T1486', 'T1489', 'T1490', 'T1491', 'T1491.001', 'T1491.002',
  'T1495', 'T1496', 'T1496.001', 'T1496.002', 'T1496.003', 'T1496.004', 'T1498', 'T1498.001',
  'T1498.002', 'T1499', 'T1499.001', 'T1499.002', 'T1499.003', 'T1499.004', 'T1529', 'T1531',
  'T1561', 'T1561.001', 'T1561.002', 'T1565', 'T1565.001', 'T1565.002', 'T1565.003', 'T1657',
  'T1667',
];

export interface AttackOutcomeReference {
  id: string,
  name: string,
  description: string,
  /** Reference dwell, in days: shown on the attack outcome's overview page, read by no engine. */
  referenceDwellDays: number,
  /**
   * `full` when the loss cannot happen without breaching the criterion on the primary asset, `lower`
   * when the breach adds a secondary share, `none` when no loss driver depends on it. At least one
   * criterion is above `none`, since the share of the attack a link transmits divides by their sum.
   */
  criteriaReached: CriteriaReached,
  terminalStep: TerminalStep,
  /** The techniques whose success realizes the outcome, held in the junction table as `impact`. */
  impactTechniqueExternalIds: ReadonlyArray<string>,
  /** Encryption does not stop the capture: what was taken is a loss as far as it is readable while still sensitive. */
  pqc: boolean,
  signatureTechniqueExternalIds: ReadonlyArray<string>,
  relatedTechniqueExternalIds: ReadonlyArray<string>,
  /** What a scenario of this outcome may choose beyond the defaults; none when absent. */
  scenarioProposals?: ReadonlyArray<ScenarioProposal>,
  /**
   * Set on an outcome no incident count can measure: its scenarios are suggested the frequency the TEF
   * catalogue reads for this other outcome. Absent, the catalogue's own row for the outcome.
   */
  frequencyBorrowedFrom?: BorrowedFrequency,
}

/**
 * The attack outcomes, each carrying the dwell time used as the median of its distribution.
 *
 * Reference dwell is expressed in days, while an organization's reaction time is stored in hours;
 * the two meet only in the kernel, which owns the conversion.
 *
 * Curated technique identifiers must resolve to a non-revoked entry of the vendored MITRE dataset:
 * an unknown or revoked identifier is silently skipped when the junction rows are built, so the
 * association is simply lost. Credential-access techniques are deliberately attached to no outcome:
 * stealing a credential is a step on the attack path, not an end state.
 */
export const ATTACK_OUTCOMES: ReadonlyArray<AttackOutcomeReference> = [
  {
    id: AttackOutcome_Ransomware,
    terminalStep: { tacticExternalId: 'TA0040' },
    impactTechniqueExternalIds: IMPACT_TECHNIQUES,
    pqc: false,
    name: 'Ransomware',
    description: 'Encryption-led extortion monetized by ransom, with exfiltration usually riding along.',
    referenceDwellDays: 3,
    criteriaReached: { availability: 'full', integrity: 'lower', confidentiality: 'full', traceability: 'none' },
    signatureTechniqueExternalIds: ['T1486', 'T1490', 'T1489', 'T1657'],
    relatedTechniqueExternalIds: ['T1048', 'T1567'],
  },
  {
    id: AttackOutcome_DataTheftExtortion,
    terminalStep: { tacticExternalId: 'TA0010' },
    impactTechniqueExternalIds: EXFILTRATION_TECHNIQUES,
    pqc: false,
    name: 'Data Theft Extortion',
    description: 'Data copied and monetized through publication or suppression pressure, without encryption.',
    referenceDwellDays: 5,
    criteriaReached: { availability: 'none', integrity: 'none', confidentiality: 'full', traceability: 'none' },
    signatureTechniqueExternalIds: ['T1657', 'T1567', 'T1048', 'T1530', 'T1020'],
    relatedTechniqueExternalIds: ['T1560', 'T1074', 'T1029', 'T1030'],
  },
  {
    id: AttackOutcome_DataBreachResale,
    terminalStep: { tacticExternalId: 'TA0010' },
    impactTechniqueExternalIds: EXFILTRATION_TECHNIQUES,
    pqc: false,
    name: 'Data Breach & Resale',
    description: 'Data copied and monetized away from the victim, learned through disclosure or downstream fraud.',
    referenceDwellDays: 21,
    criteriaReached: { availability: 'none', integrity: 'none', confidentiality: 'full', traceability: 'none' },
    signatureTechniqueExternalIds: ['T1041', 'T1048', 'T1567', 'T1005', 'T1213', 'T1530'],
    relatedTechniqueExternalIds: ['T1560', 'T1074', 'T1029', 'T1030', 'T1040'],
  },
  {
    id: AttackOutcome_FinancialFraudFundsTheft,
    terminalStep: { tacticExternalId: 'TA0040' },
    impactTechniqueExternalIds: IMPACT_TECHNIQUES,
    pqc: false,
    name: 'Financial Fraud & Funds Theft',
    description: 'Money obtained directly through business email compromise, payment diversion, payroll fraud and payment-infrastructure raids.',
    referenceDwellDays: 5,
    criteriaReached: { availability: 'none', integrity: 'full', confidentiality: 'none', traceability: 'lower' },
    signatureTechniqueExternalIds: ['T1657', 'T1534', 'T1114.003', 'T1565'],
    relatedTechniqueExternalIds: ['T1566', 'T1078', 'T1114'],
  },
  {
    id: AttackOutcome_Espionage,
    terminalStep: { tacticExternalId: 'TA0010' },
    impactTechniqueExternalIds: EXFILTRATION_TECHNIQUES,
    pqc: false,
    name: 'Espionage',
    description: 'Sustained covert collection of strategic information.',
    referenceDwellDays: 122,
    criteriaReached: { availability: 'none', integrity: 'none', confidentiality: 'full', traceability: 'none' },
    signatureTechniqueExternalIds: ['T1114', 'T1213', 'T1039', 'T1005', 'T1040', 'T1020'],
    relatedTechniqueExternalIds: ['T1014', 'T1070', 'T1542', 'T1133', 'T1685', 'T1113', 'T1056'],
  },
  {
    id: AttackOutcome_HarvestNowDecryptLater,
    terminalStep: {
      harvestTechniqueExternalIds: ['T1040', 'T1557', 'T1020.001', 'T1530', 'T1039', 'T1602', 'T1599', 'T1600', 'T1689'],
    },
    impactTechniqueExternalIds: ['T1040', 'T1557', 'T1020.001', 'T1530', 'T1039', 'T1602', 'T1599', 'T1600', 'T1689'],
    pqc: true,
    name: 'Encrypted Data Exfiltration (HNDL)',
    description: 'Data taken while encrypted, which nobody can read today: the loss comes only if it becomes readable, for instance once a quantum computer breaks its key exchange, while it is still sensitive.',
    referenceDwellDays: 122,
    criteriaReached: { availability: 'none', integrity: 'none', confidentiality: 'full', traceability: 'none' },
    signatureTechniqueExternalIds: ['T1040', 'T1557', 'T1020.001', 'T1530', 'T1039'],
    relatedTechniqueExternalIds: ['T1602', 'T1599', 'T1600', 'T1689'],
    scenarioProposals: ['entry_path', 'framing'],
    // A harvest that succeeds is never detected, so no incident count measures it: Espionage is the
    // nearest outcome the catalogue measures.
    frequencyBorrowedFrom: { outcomeId: AttackOutcome_Espionage, reason: 'undetected_harvest' },
  },
  {
    id: AttackOutcome_ServiceDisruption,
    terminalStep: { tacticExternalId: 'TA0040' },
    impactTechniqueExternalIds: IMPACT_TECHNIQUES,
    pqc: false,
    name: 'Service Disruption',
    description: 'Interruption of a service as the end state itself.',
    referenceDwellDays: 1,
    criteriaReached: { availability: 'full', integrity: 'none', confidentiality: 'none', traceability: 'none' },
    signatureTechniqueExternalIds: ['T1498', 'T1499', 'T1489', 'T1529', 'T1565'],
    relatedTechniqueExternalIds: ['T1490', 'T1531'],
  },
  {
    id: AttackOutcome_DestructiveAttack,
    terminalStep: { tacticExternalId: 'TA0040' },
    impactTechniqueExternalIds: IMPACT_TECHNIQUES,
    pqc: false,
    name: 'Destructive Attack',
    description: 'Irreversible damage with no monetization channel.',
    referenceDwellDays: 30,
    criteriaReached: { availability: 'full', integrity: 'full', confidentiality: 'none', traceability: 'none' },
    signatureTechniqueExternalIds: ['T1485', 'T1561', 'T1495', 'T1490', 'T1529'],
    relatedTechniqueExternalIds: ['T1542'],
  },
];
