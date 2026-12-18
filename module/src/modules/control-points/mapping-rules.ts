import type { MappingRuleTextMatch } from './constants';
import type { ExpectationFunction, FindingDefinitionKind, MisconfigurationCheck, MisconfigurationDefectKind, ObservationSource } from '../supporting-assets/constants';
import { isTlsPqcCheckKind, TESTED_MISCONFIGURATION_CHECK, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_KINDS } from '../supporting-assets/constants';

export interface MappingRuleText {
  readonly match: MappingRuleTextMatch,
  readonly value: string,
}

/**
 * Which finding definitions a mapping rule targets: every condition set must hold, and at least one is
 * set. A source or sub-source holds through any observation of the definition, closed or not.
 */
export interface MappingRuleCondition {
  readonly source: ObservationSource | null,
  readonly subSource: string | null,
  readonly kind: FindingDefinitionKind | null,
  readonly code: MappingRuleText | null,
  readonly name: MappingRuleText | null,
  readonly testsFamily: string | null,
  readonly testsFunction: ExpectationFunction | null,
}

export const EMPTY_MAPPING_RULE_CONDITION: MappingRuleCondition = {
  source: null,
  subSource: null,
  kind: null,
  code: null,
  name: null,
  testsFamily: null,
  testsFunction: null,
};

export const hasMappingRuleCondition = (condition: MappingRuleCondition): boolean =>
  [condition.source, condition.subSource, condition.kind, condition.code, condition.name, condition.testsFamily, condition.testsFunction]
    .some((value) => value !== null);

/**
 * Whether the expression refers back to a group (`\1` to `\9`): PostgreSQL accepts it, but its cost
 * can grow without bound, and an enabled rule is evaluated in every sync of its tenant.
 */
export const hasRegularExpressionBackreference = (pattern: string): boolean => {
  for (let index = 0; index < pattern.length - 1; index += 1) {
    if (pattern[index] === '\\') {
      if (/[1-9]/.test(pattern[index + 1])) {
        return true;
      }
      index += 1;
    }
  }
  return false;
};

export interface LegacyPair {
  readonly check: MisconfigurationCheck,
  readonly kind: MisconfigurationDefectKind,
}

const WEAKNESS_KINDS: ReadonlyArray<MisconfigurationDefectKind> = ['openaev_weakness', 'xtm_one_weakness', 'outside_weakness'];

/**
 * The condition a check and kind stand for: a weakness of any source, or a `tls-pqc` check by its code.
 * A kind no definition is filed under keeps its name as a code no definition carries.
 */
export const conditionOfLegacyPair = ({ check, kind }: LegacyPair): MappingRuleCondition => {
  if (check !== TESTED_MISCONFIGURATION_CHECK) {
    return {
      ...EMPTY_MAPPING_RULE_CONDITION,
      kind: 'misconfiguration',
      code: WEAKNESS_KINDS.includes(kind) ? null : { match: 'exact', value: kind },
    };
  }
  return {
    ...EMPTY_MAPPING_RULE_CONDITION,
    kind: 'compliance_check',
    code: { match: 'exact', value: isTlsPqcCheckKind(kind) ? TLS_PQC_CHECK_CODES[kind] : kind },
  };
};

/**
 * The check and kind the engine reads a rule by, when its condition targets exactly the findings of
 * one: null for a condition the engine has no reading of, whose rule then fills the mapping alone. A
 * weakness rule has none, since its condition targets the weaknesses of every source. Only OpenAEV
 * reports a `tls-pqc` check, so naming it or its tool narrows nothing.
 */
export const legacyPairOf = (condition: MappingRuleCondition): LegacyPair | null => {
  if (condition.testsFamily !== null || condition.testsFunction !== null || condition.name !== null
    || condition.kind !== 'compliance_check' || condition.code?.match !== 'exact'
    || (condition.source !== null && condition.source !== 'openaev')
    || (condition.subSource !== null && condition.subSource !== TESTED_MISCONFIGURATION_CHECK)) {
    return null;
  }
  const code = condition.code.value.replace(/\s/g, '').toLowerCase();
  const kind = TLS_PQC_CHECK_KINDS.find((candidate) => TLS_PQC_CHECK_CODES[candidate] === code);
  return kind === undefined ? null : { check: TESTED_MISCONFIGURATION_CHECK, kind };
};
