import type { ExpectationFunction, FindingDefinitionKind, MisconfigurationCheck, MisconfigurationDefectKind } from '../supporting-assets/constants';
import { isTlsPqcCheckKind, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_KINDS } from '../supporting-assets/constants';

/** Which finding definitions a mapping rule targets: every condition set must hold. */
export interface MappingRuleCondition {
  readonly kind: FindingDefinitionKind,
  /** Matched case-insensitively against the definition's identifier, `*` and `?` as globs. */
  readonly codePattern: string | null,
  readonly testsFamily: string | null,
  readonly testsFunction: ExpectationFunction | null,
}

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
  if (check !== 'tls-pqc') {
    return { kind: 'misconfiguration', codePattern: WEAKNESS_KINDS.includes(kind) ? null : kind, testsFamily: null, testsFunction: null };
  }
  return { kind: 'expectation', codePattern: isTlsPqcCheckKind(kind) ? TLS_PQC_CHECK_CODES[kind] : kind, testsFamily: null, testsFunction: null };
};

/**
 * The check and kind the engine reads a rule by, when its condition targets exactly the findings of
 * one: null for a condition the engine has no reading of, whose rule then fills the mapping alone. A
 * weakness rule has none, since its condition targets the weaknesses of every source.
 */
export const legacyPairOf = (condition: MappingRuleCondition): LegacyPair | null => {
  if (condition.testsFamily !== null || condition.testsFunction !== null || condition.kind !== 'expectation' || condition.codePattern === null) {
    return null;
  }
  const pattern = condition.codePattern.toLowerCase();
  const kind = TLS_PQC_CHECK_KINDS.find((candidate) => TLS_PQC_CHECK_CODES[candidate] === pattern);
  return kind === undefined ? null : { check: 'tls-pqc', kind };
};
