import { Badge, Button, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { ListFilter } from 'lucide-react';
import type { ReactElement } from 'react';
import { Fragment } from 'react';
import type { ColumnGraphFilterOption, ColumnGraphFilters, ColumnGraphFilterSection } from './column-graph-filters-utils';
import { activeFilterCount } from './column-graph-filters-utils';

interface FilterRowProps {
  option: ColumnGraphFilterOption,
  on: boolean,
  role: 'menuitemcheckbox' | 'menuitemradio',
  onPress: () => void,
}

/** A press keeps the menu open: a reader sets several filters in a row. */
const FilterRow = ({ option, on, role, onPress }: FilterRowProps): ReactElement => (
  <MenuItem
    role={role}
    aria-checked={on}
    selected={on}
    startIcon={option.swatch}
    onSelect={(event) => {
      event.preventDefault();
      onPress();
    }}
  >
    <span className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate">{option.label}</span>
      {option.count !== undefined && <span className="tabular-nums text-default-secondary">{option.count}</span>}
    </span>
  </MenuItem>
);

const SectionRows = ({ section }: { section: ColumnGraphFilterSection }): ReactElement => (
  <>
    <MenuLabel>{section.title}</MenuLabel>
    {section.options.map((option) => (section.kind === 'multi'
      ? <FilterRow key={option.id} option={option} on={section.checked.includes(option.id)} role="menuitemcheckbox" onPress={() => section.onToggle(option.id)} />
      : <FilterRow key={option.id} option={option} on={section.value === option.id} role="menuitemradio" onPress={() => section.onChange(option.id)} />))}
  </>
);

/**
 * The toolbar's Filters button, its badge counting the filters that are active, and the menu
 * holding one titled section per filter. Inside a `TooltipHintProvider`.
 */
export const ColumnGraphFiltersMenu = ({ filters }: { filters: ColumnGraphFilters }): ReactElement => {
  const active = activeFilterCount(filters.sections, filters.alsoActive);
  const label = active === 0 ? t`Filters` : plural(active, { one: 'Filters, # active', other: 'Filters, # active' });
  return (
    <Menu modal={false}>
      <MenuTrigger asChild>
        <Button
          priority="tertiary"
          aria-label={label}
          startIcon={<ListFilter className="size-4" aria-hidden />}
          endIcon={active > 0 ? <Badge content={active} tone="brand" accessibleText={false} /> : undefined}
        >
          {t`Filters`}
        </Button>
      </MenuTrigger>
      <MenuContent side="top" align="end">
        {filters.sections.map((section, index) => (
          <Fragment key={section.id}>
            {index > 0 && <MenuSeparator />}
            <SectionRows section={section} />
          </Fragment>
        ))}
        <MenuSeparator />
        <MenuItem disabled={active === 0} onSelect={filters.onClear}>
          {t`Clear the filters`}
          {active === 0 && <span className="block text-content-caption leading-content-caption">{t`No filter is active`}</span>}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
};
