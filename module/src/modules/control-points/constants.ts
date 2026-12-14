import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { MisconfigurationCheck, MisconfigurationDefectKind } from '../supporting-assets/constants';
import { TLS_PQC_REACH } from '../controls/capability/measured-coverage';
import { SECURITY_PLATFORM_FAMILY_CONTROLS } from '../controls/capability/data/security-platform-families';

/**
 * Who reads a rule. A `misconfiguration` rule is also read by the engine through its check and kind,
 * which it holds beside its condition on the finding definitions; a `mapping` rule has no such pair
 * and only fills the definitions' mappings.
 */
export const MEASUREMENT_RULE_TYPES = ['misconfiguration', 'mapping'] as const;
export type MeasurementRuleType = (typeof MEASUREMENT_RULE_TYPES)[number];

/**
 * How a rule's code or name condition reads: `exact` ignores case and whitespace, `regex` is a POSIX
 * expression PostgreSQL evaluates case-insensitively, unanchored.
 */
export const MAPPING_RULE_TEXT_MATCHES = ['exact', 'regex'] as const;
export type MappingRuleTextMatch = (typeof MAPPING_RULE_TEXT_MATCHES)[number];
export const MAPPING_RULE_TEXT_MAX_LENGTH = 200;
export const MAPPING_RULE_SOURCE_MAX_LENGTH = 200;

/**
 * `add` asserts its values beside the ones the definitions' sources assert; `replace` also silences
 * every value a source asserts on the definitions it targets, for as long as it does.
 */
export const MAPPING_RULE_MODES = ['add', 'replace'] as const;
export type MappingRuleMode = (typeof MAPPING_RULE_MODES)[number];

export const MEASUREMENT_RULE_NAME_MAX_LENGTH = 200;
export const MEASUREMENT_RULE_PREVIEW_LIMIT = 50;
export const MAPPING_CHANGE_LIMIT = 500;
/** Above the source types and sub-sources a tenant's observations name, which the condition pickers list. */
export const MAPPING_RULE_SOURCE_OPTION_LIMIT = 200;
export const MAPPING_RULE_REPLACED_SOURCE_LIMIT = 10;
/** Above the edges of any control in the catalogue, which bounds what a rule may name. */
export const MEASUREMENT_RULE_TECHNIQUE_LIMIT = 1000;

/** The catalogue id every tenant's default rule derives its own from, with the tenant's id. */
export const DEFAULT_MEASUREMENT_RULE_CATALOG_ID = '41b8ca13-93d2-40ef-8bbd-b73e4939144c';

/** Who asserts a value of a mapping: a rule, or a source through the `effects` of its open observations. */
export const MAPPING_ORIGIN_VALUES = ['rule', 'source'] as const;
export type MappingOrigin = (typeof MAPPING_ORIGIN_VALUES)[number];

export const MAPPING_CHANGE_VALUES = ['added', 'removed', 'restored', 'fell'] as const;
export type MappingChange = (typeof MAPPING_CHANGE_VALUES)[number];

/** `carried_over` is what the mapping took from the sources it replaced when it was introduced. */
export const MAPPING_CHANGE_CAUSE_VALUES = [
  'carried_over',
  'definition_filed',
  'rule_created',
  'rule_edited',
  'rule_enabled',
  'rule_disabled',
  'rule_deleted',
  'removed_by_user',
  'restored_by_user',
  'source_asserted',
  'source_closed',
  'source_changed',
  'rule_replaces_sources',
] as const;
export type MappingChangeCause = (typeof MAPPING_CHANGE_CAUSE_VALUES)[number];

export const DEFENCE_FAMILY_VALUES = Object.keys(SECURITY_PLATFORM_FAMILY_CONTROLS);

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

/** An OpenAEV expectation testing a defence of a family votes on the tested efficacy of each control the family implements. */
export const DEFAULT_FAMILY_RULES: ReadonlyArray<{ readonly family: string, readonly capabilityExternalId: string }> =
  Object.entries(SECURITY_PLATFORM_FAMILY_CONTROLS).flatMap(([family, controls]) =>
    controls.map((capabilityExternalId) => ({ family, capabilityExternalId })));

/** Every expectation the `tls-pqc` tool reports measures the post-quantum key exchange. */
export const DEFAULT_MEASURES_RULE = {
  name: 'tls-pqc: every check measures the post-quantum key exchange',
  subSource: 'tls-pqc',
  capabilityExternalId: 'DIT-PQC',
  reach: TLS_PQC_REACH,
} as const;
