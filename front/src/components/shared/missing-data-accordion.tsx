import type { FunctionComponent, ReactNode } from 'react';
import { Text } from '@filigran/design-system';
import { Notice } from './notice';
import { WarningDot } from './warning-dot';

/**
 * Shared styling for the row's call-to-action so every caller's link looks the same.
 * The link itself is built by the caller: TanStack's router types route paths and their
 * params together, and only the caller knows which params it can supply.
 */
// eslint-disable-next-line lingui/no-unlocalized-strings -- Tailwind class list, not copy
export const MISSING_DATA_ACTION_CLASS = 'shrink-0 rounded-sm px-1 py-0.5 uppercase text-filigran-brand-primary hover:bg-filigran-brand-primary/5';

export interface MissingDataRow {
  key: string,
  label: string,
  /** Kept short: the row truncates rather than wrapping. */
  description: string,
  action?: ReactNode,
}

interface MissingDataAccordionProps {
  title: ReactNode,
  items: Array<MissingDataRow>,
}

/**
 * "Something is missing, here is where to fix it" panel: an amber-railed card listing each
 * gap with a link to the page that closes it. Extracted from the risk-scenario
 * configuration accordion so the dashboards can state why a widget is empty in the same
 * language as the scenario pages.
 */
export const MissingDataAccordion: FunctionComponent<MissingDataAccordionProps> = ({ title, items }) => {
  if (items.length === 0) {
    return null;
  }

  return (
    <Notice tone="warning" title={title} collapsible>
      <ul className="flex flex-col">
        {items.map((item) => (
          <li key={item.key} className="flex min-w-0 items-center gap-2">
            <WarningDot />
            <Text as="span" variant="title-xs" className="shrink-0">{item.label}:</Text>
            <Text as="span" variant="content-base" className="truncate">{item.description}</Text>
            {item.action}
          </li>
        ))}
      </ul>
    </Notice>
  );
};
