import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { TlsPqcCheckKind } from './constants';
import type { ObservationMessage } from './observation-message';
import { SECURITY_PLATFORM_FAMILY_CONTROLS } from '../controls/capability/data/security-platform-families';
import { TLS_PQC_REACH } from '../controls/capability/measured-coverage';

type CheckDeclaration = Required<Pick<ObservationMessage, 'compliance'>> & Pick<ObservationMessage, 'effects'>;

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

/**
 * What OpenAEV declares a `tls-pqc` check checks and touches: every check checks the post-quantum
 * layer at the check's reach, and a defect also degrades what it breaks.
 */
export const tlsPqcCheckDeclaration = (kind: TlsPqcCheckKind): CheckDeclaration => {
  const compliance = { controls: [{ control: POST_QUANTUM_LAYER, reach: TLS_PQC_REACH }] };
  const defect = TLS_PQC_CHECK_DEFECTS[kind];
  return defect === null
    ? { compliance }
    : { compliance, effects: { degrades: defect.techniques.map((technique) => ({ control: defect.control, function: technique.function, technique: technique.id })) } };
};

/** The controls a technique test OpenAEV reports for a defence family tests, one message each. */
export const defenceFamilyControls = (family: string): ReadonlyArray<string> =>
  (Object.hasOwn(SECURITY_PLATFORM_FAMILY_CONTROLS, family) ? SECURITY_PLATFORM_FAMILY_CONTROLS[family] ?? [] : []);
