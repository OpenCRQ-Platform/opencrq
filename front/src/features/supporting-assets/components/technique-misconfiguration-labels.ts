import { plural, t } from '@lingui/core/macro';
import { isTestFindingKind } from '@app/module/client';
import type { TechniqueMisconfiguration } from './technique-function-utils';
import { configurationCheckName, misconfigurationDefectLabel, misconfigurationKindLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { openingFindingCount } from './technique-function-utils';

/** A finding opening a technique by its check or defect, by its definition's name when its source named neither. */
export const openingFindingLabel = ({ findingKind, kind, port, findingName }: TechniqueMisconfiguration): string => {
  if (kind === null) {
    return findingName;
  }
  return isTestFindingKind(findingKind) ? configurationCheckName(kind) : misconfigurationDefectLabel(kind, port);
};

/** The one misconfiguration opening the technique by its defect, or how many do. */
export const misconfigurationsValue = (misconfigurations: ReadonlyArray<TechniqueMisconfiguration>): string => {
  const count = openingFindingCount(misconfigurations);
  if (count === 0) {
    return t`No misconfiguration`;
  }
  return count === 1
    ? (misconfigurations[0].kind === null ? misconfigurations[0].findingName : misconfigurationKindLabel(misconfigurations[0].kind))
    : plural(count, { one: '# misconfiguration', other: '# misconfigurations' });
};

/** The one failed compliance check opening the technique by its check, or how many do. */
export const expectationsValue = (expectations: ReadonlyArray<TechniqueMisconfiguration>): string => {
  const count = openingFindingCount(expectations);
  if (count === 0) {
    return t`No failed compliance check`;
  }
  return count === 1
    ? (expectations[0].kind === null ? expectations[0].findingName : configurationCheckName(expectations[0].kind))
    : plural(count, { one: '# failed compliance check', other: '# failed compliance checks' });
};
