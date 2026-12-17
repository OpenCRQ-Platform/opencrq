import { describe, expect, it } from 'vitest';
import type { ValidObservationMessage } from './observation-message';
import { effectIdsOf, observationEffectsOf } from './observation-effects';
import { observationMessageSchema } from './observation-message';

const catalogue = {
  capabilityIdByExternalId: new Map([['DIT', 'cap-dit'], ['DIT-PQC', 'cap-pqc']]),
  knownTechniques: new Set(['T1040', 'T1557']),
};

const messageOf = (kind: 'compliance_check' | 'misconfiguration', effects: unknown): ValidObservationMessage => observationMessageSchema.parse({
  version: '1.0',
  id: 'obs-1',
  asset: { sourceAssetId: 'a-1' },
  kind,
  subject: { code: 'hybrid_key_exchange' },
  ...(kind === 'compliance_check' ? { result: 'fail' } : {}),
  effects,
});

describe('observationEffectsOf', () => {
  it('writes a row per control and per technique through it, a pass measuring on a test only', () => {
    const effects = {
      controls: [{ id: 'DIT-PQC', techniques: [{ id: 'T1040', function: 'renders_unusable' }], measures: { reach: 0.8 } }],
    };

    expect(observationEffectsOf(messageOf('compliance_check', effects), catalogue).rows).toEqual([
      { capabilityId: 'cap-pqc', techniqueExternalId: null, function: null, measures: true, reach: 0.8 },
      { capabilityId: 'cap-pqc', techniqueExternalId: 'T1040', function: 'renders_unusable', measures: false, reach: null },
    ]);
    expect(observationEffectsOf(messageOf('misconfiguration', effects), catalogue).rows[0]).toEqual(
      { capabilityId: 'cap-pqc', techniqueExternalId: null, function: null, measures: false, reach: null },
    );
  });

  it('names what it writes nowhere: an unknown control with its techniques, an unknown technique, a technique with no control', () => {
    const { rows, ignored } = observationEffectsOf(messageOf('misconfiguration', {
      controls: [
        { id: 'NOT-A-CONTROL', techniques: [{ id: 'T1040', function: 'prevent' }] },
        { id: 'DIT', techniques: [{ id: 'T9999', function: 'prevent' }, { id: 'T1557', function: 'prevent' }] },
      ],
      techniques: [{ id: 'T1190' }],
    }), catalogue);

    expect(ignored).toEqual({ controls: ['NOT-A-CONTROL'], techniques: ['T9999', 'T1190'] });
    expect(rows.map((row) => `${row.capabilityId}:${row.techniqueExternalId ?? ''}`)).toEqual(['cap-dit:', 'cap-dit:T1557']);
  });

  it('reads a control named twice as one row at the lowest reach', () => {
    const { rows } = observationEffectsOf(messageOf('compliance_check', {
      controls: [{ id: 'DIT-PQC', measures: { reach: 0.8 } }, { id: 'DIT-PQC', measures: { reach: 0.5 } }],
    }), catalogue);

    expect(rows).toEqual([{ capabilityId: 'cap-pqc', techniqueExternalId: null, function: null, measures: true, reach: 0.5 }]);
  });

  it('lists the catalogue ids a message names', () => {
    expect(effectIdsOf(messageOf('misconfiguration', { controls: [{ id: 'DIT', techniques: [{ id: 'T1557', function: 'prevent' }] }] })))
      .toEqual({ controls: ['DIT'], techniques: ['T1557'] });
  });
});
