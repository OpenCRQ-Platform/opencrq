import { describe, expect, it } from 'vitest';
import { deriveActorClass } from './actor-classes';
import {
  carriesHarvestLabel,
  HARVEST_LABEL,
  HARVEST_LABEL_PROBABILITY,
  harvestAdmissionReason,
  harvestProbabilityOf,
  usesHarvestCollectionTechnique,
  withoutHarvestLabel,
} from './harvest-admission';

const espionageActor = {
  judgedProbability: undefined,
  labelled: false,
  counterProbability: 0,
  actorClass: 'state_sponsored' as const,
  espionage: { probability: 0.8, evidenceSufficient: true },
  techniqueExternalIds: ['T1566', 'T1040'],
};

describe('harvestProbabilityOf, the rule', () => {
  it('admits a state-sponsored actor with a high Espionage probability that sniffs the network, at its Espionage probability', () => {
    expect(harvestProbabilityOf(espionageActor)).toEqual({ probability: 0.8, judged: false, judgedByLabel: false });
  });

  it('does not admit the same profile without any of the six collection techniques', () => {
    expect(harvestProbabilityOf({ ...espionageActor, techniqueExternalIds: ['T1566', 'T1005', 'T1020'] }).probability).toBe(0);
  });

  it('does not admit an actor that is not state sponsored', () => {
    for (const actorClass of ['ransomware_operator', 'opportunistic_crime', 'hacktivist', 'default'] as const) {
      expect(harvestProbabilityOf({ ...espionageActor, actorClass }).probability).toBe(0);
    }
  });

  it('does not admit an Espionage probability at or under the admission threshold, nor one without enough evidence', () => {
    expect(harvestProbabilityOf({ ...espionageActor, espionage: { probability: 0.5, evidenceSufficient: true } }).probability).toBe(0);
    expect(harvestProbabilityOf({ ...espionageActor, espionage: { probability: 0.9, evidenceSufficient: false } }).probability).toBe(0);
  });
});

describe('harvestProbabilityOf, the counter', () => {
  it('gives an actor the rule does not admit the counter probability', () => {
    expect(harvestProbabilityOf({ ...espionageActor, actorClass: 'default', counterProbability: 0.35 }))
      .toEqual({ probability: 0.35, judged: false, judgedByLabel: false });
  });

  it('keeps the larger of the counter and rule probabilities for an admitted actor', () => {
    expect(harvestProbabilityOf({ ...espionageActor, counterProbability: 0.95 }).probability).toBe(0.95);
    expect(harvestProbabilityOf({ ...espionageActor, counterProbability: 0.2 }).probability).toBe(0.8);
  });

  it('gives way to the label and to a judgment set', () => {
    expect(harvestProbabilityOf({ ...espionageActor, labelled: true, counterProbability: 0.99 }).probability).toBe(HARVEST_LABEL_PROBABILITY);
    expect(harvestProbabilityOf({ ...espionageActor, judgedProbability: 0.1, counterProbability: 0.99 }).probability).toBe(0.1);
  });
});

describe('harvestProbabilityOf, the judgments', () => {
  it('judges a labelled actor at the label probability, whatever its profile', () => {
    expect(harvestProbabilityOf({ ...espionageActor, labelled: true, actorClass: 'default', techniqueExternalIds: [] }))
      .toEqual({ probability: HARVEST_LABEL_PROBABILITY, judged: true, judgedByLabel: true });
  });

  it('lets a judgment set stating the outcome stand over the label', () => {
    expect(harvestProbabilityOf({ ...espionageActor, labelled: true, judgedProbability: 0.3 }))
      .toEqual({ probability: 0.3, judged: true, judgedByLabel: false });
  });
});

describe('usesHarvestCollectionTechnique', () => {
  it('reads a sub-technique as its parent, but traffic duplication alone for automated exfiltration', () => {
    expect(usesHarvestCollectionTechnique(['T1557.001'])).toBe(true);
    expect(usesHarvestCollectionTechnique(['t1602.002'])).toBe(true);
    expect(usesHarvestCollectionTechnique(['T1020.001'])).toBe(true);
    expect(usesHarvestCollectionTechnique(['T1020'])).toBe(false);
    expect(usesHarvestCollectionTechnique(['T10400'])).toBe(false);
    expect(usesHarvestCollectionTechnique(['T1599', 'T1530'])).toBe(true);
  });
});

describe('the harvest label', () => {
  it('is read whatever its casing and surrounding spaces, and is removed alone from what the counter reads', () => {
    expect(carriesHarvestLabel([' Harvest-Now-Decrypt-Later '])).toBe(true);
    expect(withoutHarvestLabel(['espionage', HARVEST_LABEL.toUpperCase()])).toEqual(['espionage']);
  });

  it('is not read from the quantum-vulnerable certificate labels, which change neither the label nor the class', () => {
    const certificateLabels = ['quantum-vulnerable', 'pqc-vulnerable', 'quantum vulnerable certificate'];
    expect(carriesHarvestLabel(certificateLabels)).toBe(false);
    expect(withoutHarvestLabel(certificateLabels)).toEqual(certificateLabels);
    expect(deriveActorClass(certificateLabels, null)).toBeNull();
  });
});

describe('harvestAdmissionReason', () => {
  const unjudged = { probability: 0.7, judged: false, judgedByLabel: false };

  it('names a judgment set and the analyst label apart', () => {
    expect(harvestAdmissionReason({ ...unjudged, judged: true }, 0.7)).toBe('judgment');
    expect(harvestAdmissionReason({ ...unjudged, judged: true, judgedByLabel: true }, 0.7)).toBe('label');
  });

  it('reads an unjudged probability equal to the Espionage one as the rule carrying it over', () => {
    expect(harvestAdmissionReason(unjudged, 0.7)).toBe('rule');
  });

  it('reads any other unjudged probability as the counter\'s', () => {
    expect(harvestAdmissionReason(unjudged, 0.6)).toBe('counter');
    expect(harvestAdmissionReason(unjudged, undefined)).toBe('counter');
  });
});
