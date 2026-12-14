import { Icon, IconButton } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { DeclaredEstateComparisonChart } from './declared-estate-utils';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/legacy-ui';
import { TooltipHint, TooltipHintProvider } from '../../components/shared';
import { DeclaredEstateComparisonCard } from './declared-estate-comparison-card';

interface DeclaredEstateComparisonPopoverProps {
  chart: DeclaredEstateComparisonChart,
  /** Null when the scope declares nothing. */
  declaredAt: string | Date | null,
  /** Omitted with no scope, which has no estimate to make. */
  onEstimate?: () => void,
}

/**
 * The assets per category behind a button of a list's toolbar: a figure read once in a while, which
 * leaves the page to the rows.
 */
export const DeclaredEstateComparisonPopover: FunctionComponent<DeclaredEstateComparisonPopoverProps> = ({ chart, declaredAt, onEstimate }) => {
  const [open, setOpen] = useState(false);
  const label = t`Assets per category`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <TooltipHintProvider>
        <TooltipHint hint={label}>
          <PopoverTrigger asChild>
            <IconButton priority="tertiary" size="sm" aria-label={label} active={open} icon={<Icon name="chart-bar" size={16} />} />
          </PopoverTrigger>
        </TooltipHint>
      </TooltipHintProvider>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={16}
        aria-label={label}
        className="max-h-[var(--radix-popover-content-available-height)] w-[37.5rem] max-w-[var(--radix-popover-content-available-width)] overflow-y-auto bg-transparent p-0 shadow-xl"
        // The first bar opens its hint on focus, and that hint would take the first Escape.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (event.currentTarget instanceof HTMLElement) {
            event.currentTarget.focus();
          }
        }}
      >
        <DeclaredEstateComparisonCard
          chart={chart}
          declaredAt={declaredAt}
          onEstimate={onEstimate === undefined
            ? undefined
            : () => {
              setOpen(false);
              onEstimate();
            }}
        />
      </PopoverContent>
    </Popover>
  );
};
