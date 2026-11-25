import { Tabs, TabsList, TabsTrigger } from '@filigran/design-system';
import type { ReactElement } from 'react';

export interface GraphViewOption<T extends string> {
  value: T,
  /** Says what the view answers, so the choice reads without hovering. */
  label: string,
}

interface GraphViewSwitcherProps<T extends string> {
  options: ReadonlyArray<GraphViewOption<T>>,
  value: T,
  onChange: (value: T) => void,
  ariaLabel: string,
}

/** The views a graph offers, named in words: an icon alone left readers unaware another view existed. */
export const GraphViewSwitcher = <T extends string>({ options, value, onChange, ariaLabel }: GraphViewSwitcherProps<T>): ReactElement => (
  <Tabs value={value} onValueChange={(next) => onChange(options.find((option) => option.value === next)?.value ?? value)}>
    <TabsList aria-label={ariaLabel}>
      {options.map((option) => <TabsTrigger key={option.value} value={option.value}>{option.label}</TabsTrigger>)}
    </TabsList>
  </Tabs>
);
