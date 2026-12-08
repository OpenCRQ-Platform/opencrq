import { AttackOutcome_Ransomware } from '../attack-outcomes/data/attack-outcomes-ids';

export const CRQ_RUN_ENGINES = ['attack-run', 'ransomware-v4'] as const;
export type CrqRunEngine = (typeof CRQ_RUN_ENGINES)[number];

export const DEFAULT_CRQ_RUN_ENGINE: CrqRunEngine = 'attack-run';

/** The engine that prices a scenario: only the ransomware one can be moved off the attack run engine. */
export const engineFor = (outcomeCatalogId: string | undefined, requested: CrqRunEngine): CrqRunEngine =>
  requested === 'ransomware-v4' && outcomeCatalogId === AttackOutcome_Ransomware ? 'ransomware-v4' : DEFAULT_CRQ_RUN_ENGINE;
