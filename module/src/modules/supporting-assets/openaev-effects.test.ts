import { describe, expect, it } from 'vitest';
import { SECURITY_PLATFORM_FAMILY_CONTROLS } from '../controls/capability/data/security-platform-families';
import { TLS_PQC_REACH } from '../controls/capability/measured-coverage';
import { TLS_PQC_CHECK_KINDS } from './constants';
import { observationMessageSchema } from './observation-message';
import { defenceFamilyControls, tlsPqcCheckDeclaration } from './openaev-effects';

describe('tlsPqcCheckDeclaration', () => {
  it.each(TLS_PQC_CHECK_KINDS)('checks the post-quantum layer alone at the tls-pqc reach on %s, in a shape a message carries', (kind) => {
    const { compliance, effects } = tlsPqcCheckDeclaration(kind);

    expect(observationMessageSchema.in.shape.compliance.parse(compliance)).toEqual(compliance);
    expect(effects === undefined ? undefined : observationMessageSchema.in.shape.effects.parse(effects)).toEqual(effects);
    expect(compliance.controls).toEqual([{ control: 'DIT-PQC', reach: TLS_PQC_REACH }]);
  });

  it('lowers what each defect breaks, and nothing for a curve or a key only a quantum computer breaks', () => {
    const touched = Object.fromEntries(TLS_PQC_CHECK_KINDS.map((kind) => [kind, (tlsPqcCheckDeclaration(kind).effects?.degrades ?? []).map((cell) => `${cell.control}:${cell.technique}:${cell.function}`)]));

    expect(touched).toEqual({
      no_hybrid_key_exchange: ['DIT-PQC:T1040:renders_unusable', 'DIT-PQC:T1557:renders_unusable', 'DIT-PQC:T1020.001:renders_unusable'],
      no_tls13: ['DIT-PQC:T1040:renders_unusable', 'DIT-PQC:T1557:renders_unusable'],
      legacy_protocol: ['DIT:T1557:prevent'],
      weak_certificate: ['DIT:T1557:prevent'],
      ca_on_p256: [],
      key_below_transition_floor: [],
    });
  });
});

describe('defenceFamilyControls', () => {
  it.each(Object.entries(SECURITY_PLATFORM_FAMILY_CONTROLS))('gives the controls %s implements', (family, controls) => {
    expect(defenceFamilyControls(family)).toEqual(controls);
  });

  it('gives no control for a family the catalogue does not name', () => {
    expect(defenceFamilyControls('toString')).toEqual([]);
  });

  it('gives a single control to an EDR and to a SOAR, and the three of an XDR', () => {
    expect(defenceFamilyControls('EDR')).toEqual(['EDR']);
    expect(defenceFamilyControls('SOAR')).toEqual(['SOC']);
    expect(defenceFamilyControls('XDR')).toEqual(['EDR', 'NDR', 'SEG']);
  });
});
