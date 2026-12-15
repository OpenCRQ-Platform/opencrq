import { msg, t } from '@lingui/core/macro';

export const RULE_CREATED_MESSAGE = msg`Rule created. It applies to what the sources send from now on.`;
export const RULE_SAVED_MESSAGE = msg`Rule saved. It applies to what the sources send from now on.`;

export const deleteRuleDescription = (): string => t`What it already mapped stays until the sources send those findings again.`;

export const matchCountHint = (): string => t`Open findings whose definition its conditions match`;
