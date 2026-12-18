import { describe, expect, it } from 'vitest';
import { SECURITY_PLATFORM_FAMILY_CONTROLS } from '../controls/capability/data/security-platform-families';
import { TLS_PQC_REACH } from '../controls/capability/measured-coverage';
import { TLS_PQC_CHECK_KINDS } from './constants';
import { observationMessageSchema } from './observation-message';
import { defenceFamilyEffects, tlsPqcCheckEffects } from './openaev-effects';

describe('tlsPqcCheckEffects', () => {
  it.each(TLS_PQC_CHECK_KINDS)('measures the post-quantum layer at the tls-pqc reach on %s, in a shape a message carries', (kind) => {
    const effects = tlsPqcCheckEffects(kind);

    expect(observationMessageSchema.in.shape.effects.parse(effects)).toEqual(effects);
    expect(effects.controls?.find((control) => control.id === 'DIT-PQC')?.measures).toEqual({ reach: TLS_PQC_REACH });
    expect(effects.controls?.filter((control) => control.measures !== undefined)).toHaveLength(1);
  });

  it('lowers what each defect breaks, and nothing for a curve or a key only a quantum computer breaks', () => {
    const touched = Object.fromEntries(TLS_PQC_CHECK_KINDS.map((kind) => [kind, tlsPqcCheckEffects(kind).controls?.flatMap((control) => (control.techniques ?? []).map((technique) => `${control.id}:${technique.id}:${technique.function}`))]));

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

describe('defenceFamilyEffects', () => {
  it.each(Object.entries(SECURITY_PLATFORM_FAMILY_CONTROLS))('votes on the controls %s implements', (family, controls) => {
    expect(defenceFamilyEffects(family)).toEqual({ controls: controls.map((id) => ({ id })) });
  });

  it('votes on nothing for a family the catalogue does not name', () => {
    expect(defenceFamilyEffects('toString')).toEqual({ controls: [] });
  });
});
