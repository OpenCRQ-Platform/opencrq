import { Text } from '@filigran/design-system';
import type { FunctionComponent, ReactNode } from 'react';
import type { AnyIconName } from '../ui/gap-icon';
import { AnyIcon } from '../ui/gap-icon';

export interface GraphNodeCardFact {
  label: string,
  value: ReactNode,
}

/** The node's own glyph and colour, a resolved colour or a CSS variable, which the card header and the hover halo both wear. */
export interface GraphNodeLook {
  icon: AnyIconName,
  color: string,
}

interface GraphNodeCardProps {
  title: string,
  subtitle?: string,
  look?: GraphNodeLook,
  facts: ReadonlyArray<GraphNodeCardFact>,
  children?: ReactNode,
}

const CHIP_FILL_PERCENT = 22;

/** What a column graph's hover card says about a node: its icon, name and kind, then one fact a line. */
export const GraphNodeCard: FunctionComponent<GraphNodeCardProps> = ({ title, subtitle, look, facts, children }) => (
  <div className="flex flex-col gap-2">
    <div className="flex min-w-0 items-center gap-3">
      {look !== undefined && (
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-full border-2"
          style={{ borderColor: look.color, backgroundColor: `color-mix(in srgb, ${look.color} ${CHIP_FILL_PERCENT}%, transparent)` }}
        >
          <span className="inline-flex" style={{ color: look.color }}><AnyIcon name={look.icon} size={16} /></span>
        </span>
      )}
      <div className="flex min-w-0 flex-col">
        <Text variant="content-compact-bold" as="div" className="[overflow-wrap:anywhere]">{title}</Text>
        {subtitle !== undefined && subtitle !== '' && <Text variant="content-compact" as="div" className="text-default-secondary">{subtitle}</Text>}
      </div>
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
