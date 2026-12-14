import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { TlsPqcCheckKind } from './constants';
import type { ObservationMessage } from './observation-message';
import { SECURITY_PLATFORM_FAMILY_CONTROLS } from '../controls/capability/data/security-platform-families';
import { TLS_PQC_REACH } from '../controls/capability/measured-coverage';

type ObservationEffects = NonNullable<ObservationMessage['effects']>;

const POST_QUANTUM_LAYER = 'DIT-PQC';

/**
 * The protection each `tls-pqc` defect breaks and the techniques it opens among that control's edges.
 * No TLS 1.3 opens nothing today but rules out a hybrid key exchange. A CA on P-256 and a key below
 * the transition floor break nothing on purpose: safe until a quantum computer exists, and no control
 * promises a quantum-proof identity.
 */
const TLS_PQC_CHECK_DEFECTS: Readonly<Record<TlsPqcCheckKind, { control: string, techniques: ReadonlyArray<{ id: string, function: CatalogueEdgeFunction }> } | null>> = {
  no_hybrid_key_exchange: {
    control: POST_QUANTUM_LAYER,
    techniques: [{ id: 'T1040', function: 'renders_unusable' }, { id: 'T1557', function: 'renders_unusable' }, { id: 'T1020.001', function: 'renders_unusable' }],
  },
  no_tls13: { control: POST_QUANTUM_LAYER, techniques: [{ id: 'T1040', function: 'renders_unusable' }, { id: 'T1557', function: 'renders_unusable' }] },
  legacy_protocol: { control: 'DIT', techniques: [{ id: 'T1557', function: 'prevent' }] },
  weak_certificate: { control: 'DIT', techniques: [{ id: 'T1557', function: 'prevent' }] },
  ca_on_p256: null,
  key_below_transition_floor: null,
};

/** What OpenAEV declares a `tls-pqc` check touches: every check measures the post-quantum layer, a defect also lowers what it breaks. */
export const tlsPqcCheckEffects = (kind: TlsPqcCheckKind): ObservationEffects => {
  const measured = { id: POST_QUANTUM_LAYER, measures: { reach: TLS_PQC_REACH } };
  const defect = TLS_PQC_CHECK_DEFECTS[kind];
  if (defect === null) {
    return { controls: [measured] };
  }
  const techniques = defect.techniques.map((technique) => ({ ...technique }));
  return defect.control === POST_QUANTUM_LAYER
    ? { controls: [{ ...measured, techniques }] }
    : { controls: [measured, { id: defect.control, techniques }] };
};

/** What OpenAEV declares a technique test of a defence family votes on: every control the family implements. */
export const defenceFamilyEffects = (family: string): ObservationEffects => ({
  controls: (Object.hasOwn(SECURITY_PLATFORM_FAMILY_CONTROLS, family) ? SECURITY_PLATFORM_FAMILY_CONTROLS[family] : []).map((id) => ({ id })),
});
