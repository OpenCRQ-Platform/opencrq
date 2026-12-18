import { describe, expect, it } from 'vitest';
import type { ValidObservationMessage } from './observation-message';
import { effectIdsOf, observationEffectsOf, observationStandardsOf } from './observation-effects';
import { observationMessageSchema } from './observation-message';

const catalogue = {
  capabilityIdByExternalId: new Map([['DIT', 'cap-dit'], ['DIT-PQC', 'cap-pqc'], ['PATCH', 'cap-patch']]),
  knownTechniques: new Set(['T1040', 'T1557', 'T1190', 'T1059']),
};

const messageOf = (kind: 'compliance_check' | 'misconfiguration', effects: unknown): ValidObservationMessage => observationMessageSchema.parse({
  version: '1.0',
  id: 'obs-1',
  asset: { sourceAssetId: 'a-1' },
  kind,
  subject: { code: 'hybrid_key_exchange', name: 'Hybrid key exchange' },
  ...(kind === 'compliance_check' ? { result: 'fail' } : {}),
  effects,
});

const checkOf = (compliance: unknown, effects?: unknown): ValidObservationMessage => observationMessageSchema.parse({
  version: '1.0',
  id: 'obs-1',
  asset: { sourceAssetId: 'a-1' },
  kind: 'compliance_check',
  subject: { name: 'Hybrid key exchange' },
  result: 'pass',
  compliance,
  ...(effects === undefined ? {} : { effects }),
});

describe('observationEffectsOf', () => {
  it('writes a row per degraded control and per technique through it, a reach measuring on a test only', () => {
    const effects = {
      controls: [{ id: 'DIT-PQC', measures: { reach: 0.8 } }],
      degrades: [{ control: 'DIT-PQC', function: 'renders_unusable', technique: 'T1040' }],
    };

    expect(observationEffectsOf(messageOf('compliance_check', effects), catalogue).rows).toEqual([
      { capabilityId: 'cap-pqc', techniqueExternalId: null, function: null, measures: true, reach: 0.8 },
      { capabilityId: 'cap-pqc', techniqueExternalId: 'T1040', function: 'renders_unusable', measures: false, reach: null },
    ]);
    expect(observationEffectsOf(messageOf('misconfiguration', effects), catalogue).rows[0]).toEqual(
      { capabilityId: 'cap-pqc', techniqueExternalId: null, function: null, measures: false, reach: null },
    );
  });

  it('writes the controls of the shape degrades replaces as the cells they list', () => {
    const legacy = observationEffectsOf(messageOf('compliance_check', {
      controls: [{ id: 'DIT-PQC', techniques: [{ id: 'T1040', function: 'renders_unusable' }], measures: { reach: 0.8 } }],
    }), catalogue);
    const degrades = observationEffectsOf(messageOf('compliance_check', {
      controls: [{ id: 'DIT-PQC', measures: { reach: 0.8 } }],
      degrades: [{ control: 'DIT-PQC', function: 'renders_unusable', technique: 'T1040' }],
    }), catalogue);

    expect(legacy.rows).toEqual(degrades.rows);
  });

  it('weakens a control whole when its cell names a function and no technique', () => {
    expect(observationEffectsOf(messageOf('misconfiguration', { degrades: [{ control: 'PATCH', function: 'prevent' }] }), catalogue).rows)
      .toEqual([{ capabilityId: 'cap-patch', techniqueExternalId: null, function: null, measures: false, reach: null }]);
  });

  it('keeps each technique with its role, apart from the rows the engine reads', () => {
    const { rows, techniques, ignored } = observationEffectsOf(messageOf('misconfiguration', {
      techniques: [{ id: 'T1190', role: 'exploitation' }, { id: 'T1059', role: 'primary_impact' }, { id: 'T1190', role: 'exploitation' }],
    }), catalogue);

    expect(rows).toEqual([]);
    expect(techniques).toEqual([
      { techniqueExternalId: 'T1190', role: 'exploitation' },
      { techniqueExternalId: 'T1059', role: 'primary_impact' },
    ]);
    expect(ignored).toEqual({ controls: [], techniques: [] });
  });

  it('names what it writes nowhere: an unknown control with its cells, an unknown technique', () => {
    const { rows, techniques, ignored } = observationEffectsOf(messageOf('misconfiguration', {
      degrades: [
        { control: 'NOT-A-CONTROL', function: 'prevent', technique: 'T1040' },
        { control: 'DIT', function: 'prevent', technique: 'T9999' },
        { control: 'DIT', function: 'prevent', technique: 'T1557' },
      ],
      techniques: [{ id: 'T9998', role: 'secondary_impact' }],
    }), catalogue);

    expect(ignored).toEqual({ controls: ['NOT-A-CONTROL'], techniques: ['T9999', 'T9998'] });
    expect(rows.map((row) => `${row.capabilityId}:${row.techniqueExternalId ?? ''}`)).toEqual(['cap-dit:', 'cap-dit:T1557']);
    expect(techniques).toEqual([]);
  });

  it('reads a control named twice as one row at the lowest reach', () => {
    const { rows } = observationEffectsOf(messageOf('compliance_check', {
      controls: [{ id: 'DIT-PQC', measures: { reach: 0.8 } }, { id: 'DIT-PQC', measures: { reach: 0.5 } }],
    }), catalogue);

    expect(rows).toEqual([{ capabilityId: 'cap-pqc', techniqueExternalId: null, function: null, measures: true, reach: 0.5 }]);
  });

  it('lists the catalogue ids a message names', () => {
    expect(effectIdsOf(messageOf('misconfiguration', {
      degrades: [{ control: 'DIT', function: 'prevent', technique: 'T1557' }],
      techniques: [{ id: 'T1190', role: 'exploitation' }],
    }))).toEqual({ controls: ['DIT'], techniques: ['T1557', 'T1190'] });
  });
});

describe('observationEffectsOf on a compliance check', () => {
  it('writes each control the check checks as measured, at a reach of 1 when it names none', () => {
    expect(observationEffectsOf(checkOf({ controls: [{ control: 'DIT-PQC', reach: 0.8 }, { control: 'PATCH' }] }), catalogue).rows).toEqual([
      { capabilityId: 'cap-pqc', techniqueExternalId: null, function: null, measures: true, reach: 0.8 },
      { capabilityId: 'cap-patch', techniqueExternalId: null, function: null, measures: true, reach: 1 },
    ]);
  });

  it('keeps a control it checks measured when its failure also degrades it, and names an unknown control', () => {
    const written = observationEffectsOf(checkOf(
      { controls: [{ control: 'DIT-PQC', reach: 0.8 }, { control: 'NOPE' }] },
      { degrades: [{ control: 'DIT-PQC', function: 'renders_unusable', technique: 'T1040' }] },
    ), catalogue);

    expect(written.rows).toEqual([
      { capabilityId: 'cap-pqc', techniqueExternalId: null, function: null, measures: true, reach: 0.8 },
      { capabilityId: 'cap-pqc', techniqueExternalId: 'T1040', function: 'renders_unusable', measures: false, reach: null },
    ]);
    expect(written.ignored.controls).toEqual(['NOPE']);
    expect(effectIdsOf(checkOf({ controls: [{ control: 'DIT-PQC' }] })).controls).toEqual(['DIT-PQC']);
  });

  it('keeps each standard once, with no version when it names none', () => {
    expect(observationStandardsOf(checkOf({ standards: [
      { name: 'CIS', id: '9.1.1', version: '1.0.0' },
      { name: 'STIG', id: 'V-63399', version: null },
      { name: 'CIS', id: '9.1.1', version: '1.0.0' },
    ] }))).toEqual([
      { name: 'CIS', standardId: '9.1.1', version: '1.0.0' },
      { name: 'STIG', standardId: 'V-63399', version: null },
    ]);
  });
});

describe('observationMessageSchema effects', () => {
  it('refuses a cell naming a technique without the function it plays on', () => {
    expect(observationMessageSchema.safeParse({
      version: '1.0', id: 'obs-1', asset: { sourceAssetId: 'a-1' }, kind: 'misconfiguration', subject: { code: 'x' },
      effects: { degrades: [{ control: 'DIT', technique: 'T1557' }] },
    }).success).toBe(false);
  });
});
