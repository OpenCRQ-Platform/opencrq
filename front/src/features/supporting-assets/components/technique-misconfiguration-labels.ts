import { plural, t } from '@lingui/core/macro';
import type { TechniqueMisconfiguration } from './technique-function-utils';
import { configurationCheckName, misconfigurationKindLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { openingFindingCount } from './technique-function-utils';

/** The one misconfiguration opening the technique by its defect, or how many do. */
export const misconfigurationsValue = (misconfigurations: ReadonlyArray<TechniqueMisconfiguration>): string => {
  const count = openingFindingCount(misconfigurations);
  if (count === 0) {
    return t`No misconfiguration`;
  }
  return count === 1
    ? misconfigurationKindLabel(misconfigurations[0].kind)
    : plural(count, { one: '# misconfiguration', other: '# misconfigurations' });
};

/** The one failed expectation opening the technique by its check, or how many do. */
export const expectationsValue = (expectations: ReadonlyArray<TechniqueMisconfiguration>): string => {
  const count = openingFindingCount(expectations);
  if (count === 0) {
    return t`No failed expectation`;
  }
  return count === 1
    ? configurationCheckName(expectations[0].kind)
    : plural(count, { one: '# failed expectation', other: '# failed expectations' });
};
