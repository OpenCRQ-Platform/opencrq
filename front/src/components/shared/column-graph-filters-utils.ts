import type { ReactNode } from 'react';

export interface ColumnGraphFilterOption {
  id: string,
  label: string,
  /** What the option stands for on the drawing, shown after its label. */
  count?: number,
  /** Drawn before the label: a line sample, a colour. */
  swatch?: ReactNode,
}

/** Several options, each checked (shown) or not. */
export interface ColumnGraphMultiFilter {
  kind: 'multi',
  id: string,
  title: string,
  options: ReadonlyArray<ColumnGraphFilterOption>,
  /** The ids of the options that are on. */
  checked: ReadonlyArray<string>,
  /** The ids on when no filter is active: every option when left out. */
  defaults?: ReadonlyArray<string>,
  onToggle: (optionId: string) => void,
}

/** One choice among the options, which `neutral` names the one standing for no filter. */
export interface ColumnGraphSingleFilter {
  kind: 'single',
  id: string,
  title: string,
  options: ReadonlyArray<ColumnGraphFilterOption>,
  value: string,
  neutral: string,
  onChange: (optionId: string) => void,
}

export type ColumnGraphFilterSection = ColumnGraphMultiFilter | ColumnGraphSingleFilter;

/** What a card puts behind the toolbar's Filters button. */
export interface ColumnGraphFilters {
  sections: ReadonlyArray<ColumnGraphFilterSection>,
  /** Puts every filter of every section back, in one write to the address. */
  onClear: () => void,
  /** What else narrows the drawing and `onClear` puts back, such as the legend rows faded out: counted among the active filters. */
  alsoActive?: number,
}

/** Options whose state differs from the one they have when no filter is active. */
export const activeInSection = (section: ColumnGraphFilterSection): number => {
  if (section.kind === 'single') {
    return section.value === section.neutral ? 0 : 1;
  }
  const defaults = new Set(section.defaults ?? section.options.map((option) => option.id));
  const checked = new Set(section.checked);
  return section.options.filter((option) => defaults.has(option.id) !== checked.has(option.id)).length;
};

export const activeFilterCount = (sections: ReadonlyArray<ColumnGraphFilterSection>, alsoActive = 0): number =>
  sections.reduce((total, section) => total + activeInSection(section), alsoActive);
