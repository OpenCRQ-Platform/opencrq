import { Icon } from '@filigran/design-system';
import type { FunctionComponent, ReactNode } from 'react';
import { useState } from 'react';

/**
 * One counted, collapsible group of connectors. The header is a plain button rather than the design
 * system Accordion, which insets its content and would narrow the connector cards out of line with the search bar.
 */
export const ConnectorSectionHeader: FunctionComponent<{
  title: string,
  icon: ReactNode,
  count: number,
  children: ReactNode,
}> = ({ title, icon, count, children }) => {
  const [isOpen, setIsOpen] = useState(true);

  return (
    <section className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        className="flex w-full items-center gap-3 text-left"
      >
        <span
          aria-hidden="true"
          className="flex size-6 items-center justify-center rounded-[var(--radius-sm)] bg-elevation-highlight text-filigran-brand-primary"
        >
          {icon}
        </span>
        <span className="font-title-xs text-title-xs">{title}</span>
        <span className="font-content-compact text-content-compact rounded-[var(--radius-sm)] bg-elevation-highlight px-2 py-0.5 tabular-nums text-default-secondary">
          {count}
        </span>
        <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={16} className="text-default-secondary" />
      </button>
      {isOpen && children}
    </section>
  );
};
