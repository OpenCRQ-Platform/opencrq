import { SECURITY_NEED_LEVELS } from '@app/module/client';
import { t } from '@lingui/core/macro';
import type { ColumnGraphSingleFilter } from '../../../components/shared/column-graph-filters-utils';
import type { OverallLevelFilter } from '../primary-asset-fields-utils';
import { securityNeedLabel } from '../primary-asset-fields-labels';

/** A business function is free text, so the "every function" option needs a value no function takes. */
export const ALL_BUSINESS_FUNCTIONS = '__all_business_functions__';

export const OVERALL_LEVEL_FILTERS: ReadonlyArray<OverallLevelFilter> = ['all', 'not_set', ...SECURITY_NEED_LEVELS];

export const businessFunctionFilter = (
  options: ReadonlyArray<string>,
  value: string,
  onChange: (businessFunction: string) => void,
): ColumnGraphSingleFilter => ({
  kind: 'single',
  id: 'business-function',
  title: t`Business function`,
  options: [{ id: ALL_BUSINESS_FUNCTIONS, label: t`All business functions` }, ...options.map((option) => ({ id: option, label: option }))],
  value: value === '' ? ALL_BUSINESS_FUNCTIONS : value,
  neutral: ALL_BUSINESS_FUNCTIONS,
  onChange: (optionId) => onChange(optionId === ALL_BUSINESS_FUNCTIONS ? '' : optionId),
});

export const overallLevelFilter = (
  value: OverallLevelFilter,
  onChange: (level: OverallLevelFilter) => void,
): ColumnGraphSingleFilter => ({
  kind: 'single',
  id: 'overall-level',
  title: t`Overall level`,
  options: [
    { id: 'all', label: t`All levels` },
    ...[...SECURITY_NEED_LEVELS].reverse().map((level) => ({ id: level, label: securityNeedLabel(level) })),
    { id: 'not_set', label: t`Not set` },
  ],
  value,
  neutral: 'all',
  onChange: (optionId) => onChange(OVERALL_LEVEL_FILTERS.find((level) => level === optionId) ?? 'all'),
});
