import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { MisconfigurationCheck, MisconfigurationDefectKind } from '../supporting-assets/constants';

/** What a measurement rule counts against a control or a layer: one kind of misconfiguration a source reports. */
export const MEASUREMENT_RULE_TYPES = ['misconfiguration'] as const;
export type MeasurementRuleType = (typeof MEASUREMENT_RULE_TYPES)[number];

export const MEASUREMENT_RULE_NAME_MAX_LENGTH = 200;
export const MEASUREMENT_RULE_PREVIEW_LIMIT = 50;
/** Above the edges of any control in the catalogue, which bounds what a rule may name. */
export const MEASUREMENT_RULE_TECHNIQUE_LIMIT = 1000;

/** The catalogue id every tenant's default rule derives its own from, with the tenant's id. */
export const DEFAULT_MEASUREMENT_RULE_CATALOG_ID = '41b8ca13-93d2-40ef-8bbd-b73e4939144c';

/** A technique a misconfiguration opens on its asset, through one function of its rule's control or layer. */
export interface MeasurementRuleTechnique {
  readonly techniqueExternalId: string,
  readonly function: CatalogueEdgeFunction,
}

/**
 * The misconfiguration rules every tenant starts with, each counting a defect against the one
 * protection it breaks: no TLS 1.3 opens nothing today but rules out a hybrid key exchange. A failed
 * handshake and a port not checked have none, the check could not see the key exchange, so they read
 * as untested. A certificate authority on P-256 and a key below the transition floor have none on
 * purpose: safe until a quantum computer exists and no control promises a quantum-proof identity, so
 * they stay findings that lower nothing. Each names the techniques its defect opens, among the edges
 * of its control or layer.
 */
export const DEFAULT_MISCONFIGURATION_RULES: ReadonlyArray<{
  readonly name: string,
  readonly check: MisconfigurationCheck,
  readonly kind: MisconfigurationDefectKind,
  readonly capabilityExternalId: string,
  readonly techniques: ReadonlyArray<MeasurementRuleTechnique>,
}> = [
  {
    name: 'tls-pqc: no hybrid key exchange',
    check: 'tls-pqc',
    kind: 'no_hybrid_key_exchange',
    capabilityExternalId: 'DIT-PQC',
    techniques: [
      { techniqueExternalId: 'T1040', function: 'renders_unusable' },
      { techniqueExternalId: 'T1557', function: 'renders_unusable' },
      { techniqueExternalId: 'T1020.001', function: 'renders_unusable' },
    ],
  },
  {
    name: 'tls-pqc: no TLS 1.3',
    check: 'tls-pqc',
    kind: 'no_tls13',
    capabilityExternalId: 'DIT-PQC',
    techniques: [
      { techniqueExternalId: 'T1040', function: 'renders_unusable' },
      { techniqueExternalId: 'T1557', function: 'renders_unusable' },
    ],
  },
  {
    name: 'tls-pqc: legacy protocol accepted',
    check: 'tls-pqc',
    kind: 'legacy_protocol',
    capabilityExternalId: 'DIT',
    techniques: [{ techniqueExternalId: 'T1557', function: 'prevent' }],
  },
  {
    name: 'tls-pqc: weak certificate',
    check: 'tls-pqc',
    kind: 'weak_certificate',
    capabilityExternalId: 'DIT',
    techniques: [{ techniqueExternalId: 'T1557', function: 'prevent' }],
  },
];
