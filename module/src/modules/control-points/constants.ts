import type { CatalogueEdgeFunction } from '../controls/capability/constants';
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
/**
 * Namespaces the advisory lock a tenant's rule writes take exclusive, and every message applying its
 * rules, with `apply_mapping_rules`, takes shared.
 */
export const MAPPING_RULES_LOCK_CLASS = 1568;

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
  'rule_applied',
  'rule_no_longer_applies',
] as const;
export type MappingChangeCause = (typeof MAPPING_CHANGE_CAUSE_VALUES)[number];

export const DEFENCE_FAMILY_VALUES = Object.keys(SECURITY_PLATFORM_FAMILY_CONTROLS);

/** A technique a misconfiguration opens on its asset, through one function of its rule's control or layer. */
export interface MeasurementRuleTechnique {
  readonly techniqueExternalId: string,
  readonly function: CatalogueEdgeFunction,
}
