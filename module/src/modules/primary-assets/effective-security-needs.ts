import type { SecurityNeedCriterion, SecurityNeedLevel } from './constants';
import {
  BUSINESS_VALUE_CATEGORY_DEFAULT_NEEDS,
  REGULATED_BUSINESS_VALUE_CATEGORY_CODE,
} from '../business-value-categories/data/business-value-categories-default-needs';
import { SECURITY_NEED_LEVELS } from './constants';

export type SecurityNeedOrigin = 'rated' | 'defaulted';

export interface EffectiveSecurityNeed {
  level: SecurityNeedLevel,
  origin: SecurityNeedOrigin,
  /** The categories whose profile gives a defaulted level, in the order the codes came; empty when rated. */
  categoryCodes: Array<string>,
}

export type EffectiveSecurityNeeds = Record<SecurityNeedCriterion, EffectiveSecurityNeed | null>;

const REGULATED_ALONE_LEVEL: SecurityNeedLevel = 'high';
const REGULATED_TRACEABILITY_FLOOR: SecurityNeedLevel = 'high';

const rank = (level: SecurityNeedLevel): number => SECURITY_NEED_LEVELS.indexOf(level);

const higherOf = (a: SecurityNeedLevel, b: SecurityNeedLevel): SecurityNeedLevel => (rank(b) > rank(a) ? b : a);

const oneLevelAbove = (level: SecurityNeedLevel): SecurityNeedLevel =>
  SECURITY_NEED_LEVELS[Math.min(rank(level) + 1, SECURITY_NEED_LEVELS.length - 1)];

const defaultedNeed = (
  criterion: SecurityNeedCriterion,
  profiledCodes: ReadonlyArray<string>,
  regulated: boolean,
): EffectiveSecurityNeed | null => {
  if (profiledCodes.length === 0) {
    return regulated
      ? { level: REGULATED_ALONE_LEVEL, origin: 'defaulted', categoryCodes: [REGULATED_BUSINESS_VALUE_CATEGORY_CODE] }
      : null;
  }
  const levelOf = (code: string): SecurityNeedLevel => BUSINESS_VALUE_CATEGORY_DEFAULT_NEEDS[code][criterion];
  const highest = profiledCodes.map(levelOf).reduce(higherOf);
  const from = profiledCodes.filter((code) => levelOf(code) === highest);
  if (!regulated) {
    return { level: highest, origin: 'defaulted', categoryCodes: from };
  }
  const raised = criterion === 'traceability'
    ? higherOf(oneLevelAbove(highest), REGULATED_TRACEABILITY_FLOOR)
    : oneLevelAbove(highest);
  return {
    level: raised,
    origin: 'defaulted',
    categoryCodes: raised === highest ? from : [...from, REGULATED_BUSINESS_VALUE_CATEGORY_CODE],
  };
};

/**
 * The needs a primary asset is read with: on each criterion the rated level, whatever it is, and on
 * a criterion left unrated the highest default profile of its business value categories. A
 * regulated function or data raises the profile of the categories ticked with it by one level,
 * capped at the top of the scale, with traceability at least high; ticked alone it gives high.
 */
export const resolveEffectiveSecurityNeeds = (
  rated: Readonly<Record<SecurityNeedCriterion, SecurityNeedLevel | null>>,
  categoryCodes: ReadonlyArray<string>,
): EffectiveSecurityNeeds => {
  const codes = [...new Set(categoryCodes)];
  const profiledCodes = codes.filter((code) => Object.hasOwn(BUSINESS_VALUE_CATEGORY_DEFAULT_NEEDS, code));
  const regulated = codes.includes(REGULATED_BUSINESS_VALUE_CATEGORY_CODE);
  const need = (criterion: SecurityNeedCriterion): EffectiveSecurityNeed | null => {
    const level = rated[criterion];
    return level === null ? defaultedNeed(criterion, profiledCodes, regulated) : { level, origin: 'rated', categoryCodes: [] };
  };
  return {
    availability: need('availability'),
    integrity: need('integrity'),
    confidentiality: need('confidentiality'),
    traceability: need('traceability'),
  };
};
