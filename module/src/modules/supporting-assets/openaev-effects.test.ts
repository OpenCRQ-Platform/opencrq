import { describe, expect, it } from 'vitest';
import { TLS_PQC_REACH } from '../controls/capability/measured-coverage';
import { TLS_PQC_CHECK_KINDS } from './constants';
import { observationMessageSchema } from './observation-message';
import { tlsPqcCheckDeclaration } from './openaev-effects';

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
