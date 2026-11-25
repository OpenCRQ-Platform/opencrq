import { Text } from '@filigran/design-system';
import type { FunctionComponent, ReactNode } from 'react';

export interface GraphNodeCardFact {
  label: string,
  value: ReactNode,
}

interface GraphNodeCardProps {
  title: string,
  subtitle?: string,
  facts: ReadonlyArray<GraphNodeCardFact>,
  children?: ReactNode,
}

/** What a column graph's hover card says about a node: its name, its kind, then one fact a line. */
export const GraphNodeCard: FunctionComponent<GraphNodeCardProps> = ({ title, subtitle, facts, children }) => (
  <div className="flex flex-col gap-2">
    <div className="flex min-w-0 flex-col">
      <Text variant="content-compact-bold" as="div" className="[overflow-wrap:anywhere]">{title}</Text>
      {subtitle !== undefined && subtitle !== '' && <div className="text-default-secondary">{subtitle}</div>}
    </div>
    {facts.length > 0 && (
      <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1">
        {facts.map((fact) => (
          <div key={fact.label} className="contents">
            <dt className="text-default-secondary">{fact.label}</dt>
            <dd className="[overflow-wrap:anywhere]">{fact.value}</dd>
          </div>
        ))}
      </dl>
    )}
    {children}
  </div>
);
