import type { ActorClass } from './actor-classes';
import { OUTCOME_WEIGHT_THRESHOLD } from './outcome-counter/outcome-weight';

/**
 * The OpenCTI label an analyst puts on an intrusion set or a campaign that harvests encrypted
 * traffic. Provisional: the name is still to be agreed with the threat intelligence side.
 */
export const HARVEST_LABEL = 'harvest-now-decrypt-later';

/** The probability a labelled actor is judged to harvest at: a judgment, revisable. */
export const HARVEST_LABEL_PROBABILITY = 0.9;

/**
 * The techniques that collect encrypted data in bulk, the documented precondition of a harvest:
 * network sniffing, adversary-in-the-middle, traffic duplication, network device configuration dump,
 * network boundary bridging and data from cloud storage. A parent technique admits its
 * sub-techniques; traffic duplication is a sub-technique and admits itself alone, its parent being
 * automated exfiltration.
 */
export const HARVEST_COLLECTION_TECHNIQUES: ReadonlyArray<string> = ['T1040', 'T1557', 'T1020.001', 'T1602', 'T1599', 'T1530'];

const normalizeLabel = (label: string): string => label.trim().toLowerCase();

export const carriesHarvestLabel = (labels: ReadonlyArray<string>): boolean =>
  labels.some((label) => normalizeLabel(label) === HARVEST_LABEL);

/** The labels without the harvest label, which the outcome counter must not read: it would move every other outcome. */
export const withoutHarvestLabel = (labels: ReadonlyArray<string>): Array<string> =>
  labels.filter((label) => normalizeLabel(label) !== HARVEST_LABEL);

export const usesHarvestCollectionTechnique = (techniqueExternalIds: ReadonlyArray<string>): boolean =>
  techniqueExternalIds.some((externalId) => {
    const id = externalId.trim().toUpperCase();
    return HARVEST_COLLECTION_TECHNIQUES.some((technique) =>
      id === technique || (!technique.includes('.') && id.startsWith(`${technique}.`)));
  });

/** Which of `harvestProbabilityOf`'s steps gave an actor its harvest probability. */
export const HARVEST_ADMISSION_REASONS = ['judgment', 'label', 'rule', 'counter'] as const;
export type HarvestAdmissionReason = (typeof HARVEST_ADMISSION_REASONS)[number];

/**
 * Reads back which step wrote a stored harvest probability. The rule carries the Espionage
 * probability over unchanged, so an unjudged probability equal to the stored Espionage one is the
 * rule's; a larger counter probability won otherwise.
 */
export const harvestAdmissionReason = (
  row: { probability: number, judged: boolean, judgedByLabel: boolean },
  espionageProbability: number | undefined,
): HarvestAdmissionReason => {
  if (row.judged) {
    return row.judgedByLabel ? 'label' : 'judgment';
  }
  return row.probability === espionageProbability ? 'rule' : 'counter';
};

export interface HarvestProbability {
  probability: number,
  judged: boolean,
  judgedByLabel: boolean,
}

/**
 * The probability an actor harvests encrypted data, in order: the judgment set's when it states one,
 * the analyst's label, then the larger of the counter's and the rule's. The rule (state sponsored,
 * Espionage above the admission threshold on a record with enough evidence, and a collection
 * technique) carries the Espionage probability over, a floor under the counter for the profile it names.
 */
export const harvestProbabilityOf = (actor: {
  judgedProbability: number | undefined,
  labelled: boolean,
  counterProbability: number,
  actorClass: ActorClass,
  espionage: { probability: number, evidenceSufficient: boolean } | undefined,
  techniqueExternalIds: ReadonlyArray<string>,
}): HarvestProbability => {
  if (actor.judgedProbability !== undefined) {
    return { probability: actor.judgedProbability, judged: true, judgedByLabel: false };
  }
  if (actor.labelled) {
    return { probability: HARVEST_LABEL_PROBABILITY, judged: true, judgedByLabel: true };
  }
  const { espionage } = actor;
  const ruleAdmits = actor.actorClass === 'state_sponsored'
    && espionage !== undefined
    && espionage.evidenceSufficient
    && espionage.probability > OUTCOME_WEIGHT_THRESHOLD
    && usesHarvestCollectionTechnique(actor.techniqueExternalIds);
  return { probability: Math.max(actor.counterProbability, ruleAdmits ? espionage.probability : 0), judged: false, judgedByLabel: false };
};
