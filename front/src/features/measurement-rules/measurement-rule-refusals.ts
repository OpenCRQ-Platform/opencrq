import { t } from '@lingui/core/macro';

/** What a person reads when a rule write or read gave up on a timeout, by the error's reason; null for any other error. */
export const ruleTimeoutMessage = (reason: string | null | undefined): string | null => {
  if (reason === 'MAPPING_RULES_BUSY') {
    return t`Findings are being written for this tenant. Try again in a moment.`;
  }
  if (reason === 'MAPPING_RULE_TOO_SLOW') {
    return t`This condition takes too long to evaluate. Narrow it and try again.`;
  }
  return null;
};
