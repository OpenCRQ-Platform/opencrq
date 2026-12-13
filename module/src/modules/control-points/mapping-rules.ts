import type { ExpectationFunction, FindingDefinitionKind, MisconfigurationCheck, MisconfigurationDefectKind } from '../supporting-assets/constants';
import { isTlsPqcCheckKind, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_KINDS } from '../supporting-assets/constants';

/** Which finding definitions a mapping rule targets: every condition set must hold. */
export interface MappingRuleCondition {
  readonly kind: FindingDefinitionKind,
  readonly namespace: string,
  /** Matched case-insensitively against the definition's identifier, `*` and `?` as globs. */
  readonly codePattern: string | null,
  readonly testsFamily: string | null,
  readonly testsFunction: ExpectationFunction | null,
}

export interface LegacyPair {
  readonly check: MisconfigurationCheck,
  readonly kind: MisconfigurationDefectKind,
}

const WEAKNESS_PAIRS: ReadonlyArray<LegacyPair & { readonly namespace: string }> = [
  { namespace: 'openaev', check: 'openaev-weakness', kind: 'openaev_weakness' },
  { namespace: 'xtm-one', check: 'xtm-one-weakness', kind: 'xtm_one_weakness' },
];

/**
 * The condition a check and kind stand for, the backfill of the migration that introduced the
 * conditions: a kind no definition is filed under keeps its name as a code no definition carries.
 */
export const conditionOfLegacyPair = ({ check, kind }: LegacyPair): MappingRuleCondition => {
  const weakness = WEAKNESS_PAIRS.find((pair) => pair.check === check);
  if (weakness !== undefined) {
    return { kind: 'misconfiguration', namespace: weakness.namespace, codePattern: weakness.kind === kind ? null : kind, testsFamily: null, testsFunction: null };
  }
  return { kind: 'expectation', namespace: 'tls-pqc', codePattern: isTlsPqcCheckKind(kind) ? TLS_PQC_CHECK_CODES[kind] : kind, testsFamily: null, testsFunction: null };
};

/**
 * The check and kind the engine reads a rule by, when its condition targets exactly the findings of
 * one: null for a condition the engine has no reading of, whose rule then fills the mapping alone.
 */
export const legacyPairOf = (condition: MappingRuleCondition): LegacyPair | null => {
  if (condition.testsFamily !== null || condition.testsFunction !== null) {
    return null;
  }
  if (condition.kind === 'misconfiguration' && condition.codePattern === null) {
    const weakness = WEAKNESS_PAIRS.find((pair) => pair.namespace === condition.namespace);
    return weakness === undefined ? null : { check: weakness.check, kind: weakness.kind };
  }
  if (condition.kind === 'expectation' && condition.namespace === 'tls-pqc' && condition.codePattern !== null) {
    const pattern = condition.codePattern.toLowerCase();
    const kind = TLS_PQC_CHECK_KINDS.find((candidate) => TLS_PQC_CHECK_CODES[candidate] === pattern);
    return kind === undefined ? null : { check: 'tls-pqc', kind };
  }
  return null;
};
