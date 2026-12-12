import type { SecurityNeedCriterion, SecurityNeedLevel } from '../../primary-assets/constants';

export type SecurityNeedsProfile = Readonly<Record<SecurityNeedCriterion, SecurityNeedLevel>>;

/** Carries no profile of its own: it raises the profile of the categories ticked with it. */
export const REGULATED_BUSINESS_VALUE_CATEGORY_CODE = 'regulated-function-or-data';

/**
 * The needs a primary asset takes from its categories on a criterion left unrated, keyed by the
 * category's `code`. A starting point a rating overrides, not an assessment.
 */
export const BUSINESS_VALUE_CATEGORY_DEFAULT_NEEDS: Readonly<Record<string, SecurityNeedsProfile>> = {
  'operations-and-services': { availability: 'high', integrity: 'high', confidentiality: 'low', traceability: 'medium' },
  'services-under-commitments': { availability: 'very_high', integrity: 'high', confidentiality: 'medium', traceability: 'medium' },
  'physical-assets-and-facilities': { availability: 'very_high', integrity: 'very_high', confidentiality: 'low', traceability: 'medium' },
  'personal-data': { availability: 'low', integrity: 'medium', confidentiality: 'high', traceability: 'high' },
  'payment-card-data': { availability: 'low', integrity: 'medium', confidentiality: 'very_high', traceability: 'high' },
  'proprietary-information': { availability: 'medium', integrity: 'high', confidentiality: 'very_high', traceability: 'medium' },
  'data-entrusted-by-others': { availability: 'medium', integrity: 'high', confidentiality: 'very_high', traceability: 'high' },
  'own-funds-and-payment-authority': { availability: 'high', integrity: 'very_high', confidentiality: 'medium', traceability: 'very_high' },
  'funds-and-assets-held-for-others': { availability: 'high', integrity: 'very_high', confidentiality: 'high', traceability: 'very_high' },
};
