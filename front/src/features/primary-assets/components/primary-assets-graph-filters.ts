import { t } from '@lingui/core/macro';
import type { ColumnGraphMultiFilter } from '../../../components/shared/column-graph-filters-utils';
import type { OverallLevelId } from '../primary-asset-fields-utils';
import { securityNeedLabel } from '../primary-asset-fields-labels';
import { businessFunctionKey, NO_BUSINESS_FUNCTION, OVERALL_LEVEL_IDS } from '../primary-asset-fields-utils';

/** A business function is free text, so the list's "every function" item needs a value no function takes. */
export const ALL_BUSINESS_FUNCTIONS = '__all_business_functions__';

/** The list's item standing for a set that is neither everything nor one option. */
export const SEVERAL_VALUE = '__several__';

export const businessFunctionLabel = (option: string): string => (option === NO_BUSINESS_FUNCTION ? t`No business function` : option);

export const businessFunctionFilter = (
  options: ReadonlyArray<string>,
  hidden: ReadonlyArray<string>,
  counts: ReadonlyMap<string, number>,
  onToggle: (businessFunction: string) => void,
): ColumnGraphMultiFilter => ({
  kind: 'multi',
  id: 'business-function',
  title: t`Business function`,
  options: options.map((option) => ({ id: option, label: businessFunctionLabel(option), count: counts.get(businessFunctionKey(option)) ?? 0 })),
  checked: options.filter((option) => !hidden.includes(option)),
  onToggle,
});

export const overallLevelLabel = (level: OverallLevelId): string => (level === 'not_set' ? t`Not set` : securityNeedLabel(level));

export const overallLevelFilter = (
  hidden: ReadonlyArray<OverallLevelId>,
  counts: ReadonlyMap<OverallLevelId, number>,
  onToggle: (level: OverallLevelId) => void,
): ColumnGraphMultiFilter => ({
  kind: 'multi',
  id: 'overall-level',
  title: t`Overall level`,
  options: OVERALL_LEVEL_IDS.map((level) => ({ id: level, label: overallLevelLabel(level), count: counts.get(level) ?? 0 })),
  checked: OVERALL_LEVEL_IDS.filter((level) => !hidden.includes(level)),
  onToggle: (optionId) => {
    const level = OVERALL_LEVEL_IDS.find((candidate) => candidate === optionId);
    if (level !== undefined) {
      onToggle(level);
    }
  },
});
