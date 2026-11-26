import { Button, Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { ChevronDown, Waypoints } from 'lucide-react';
import type { ReactElement } from 'react';
import type { FocusHops, FocusHopsOption } from './column-graph-focus-hops-utils';
import { TooltipHint } from './tooltip-hint';

/** The choices of a graph that names nothing of its own: "1 · 2 · 3 · All" links from the centre. */
export const defaultFocusHopsOptions = (): ReadonlyArray<FocusHopsOption> => [
  { value: 1, label: t`1 link`, short: '1' },
  { value: 2, label: t`2 links`, short: '2' },
  { value: 3, label: t`3 links`, short: '3' },
  { value: 'all', label: t`All`, short: t`All` },
];

export const focusHopsTitle = (): string => t`Links from the centre`;

/** What the choice leaves out, counted: `null` when it leaves nothing out. */
export const focusHopsNote = (reach: FocusHops, beyond: number): string | null => {
  if (beyond === 0 || reach === 'all') {
    return null;
  }
  return plural(reach, { one: `${beyond} beyond # link`, other: `${beyond} beyond # links` });
};

interface ColumnGraphFocusHopsProps {
  options: ReadonlyArray<FocusHopsOption>,
  value: FocusHops,
  /** The nodes the choice leaves out of the drawing. */
  beyond: number,
  /** The toolbar is short of room: the note moves into the tooltip. */
  compact: boolean,
  onChange: (hops: FocusHops) => void,
}

/**
 * The depth of a focus: a menu of how many links from the centre are drawn, and a note counting what
 * lies further. Inside a `TooltipHintProvider`.
 */
export const ColumnGraphFocusHops = ({ options, value, beyond, compact, onChange }: ColumnGraphFocusHopsProps): ReactElement => {
  const current = options.find((option) => option.value === value) ?? options[0];
  const note = focusHopsNote(value, beyond);
  const title = focusHopsTitle();
  const currentLabel = current.label;
  return (
    <>
      <Menu modal={false}>
        <TooltipHint hint={compact && note !== null ? <span className="flex flex-col gap-0.5"><span>{title}</span><span>{note}</span></span> : title}>
          <MenuTrigger asChild>
            <Button
              priority="tertiary"
              aria-label={t`${title}: ${currentLabel}`}
              startIcon={<Waypoints className="size-4" aria-hidden />}
              endIcon={<ChevronDown className="size-3.5" aria-hidden />}
            >
              {current.short}
            </Button>
          </MenuTrigger>
        </TooltipHint>
        <MenuContent side="top" align="start">
          <MenuLabel>{title}</MenuLabel>
          {options.map((option) => (
            <MenuItem
              key={String(option.value)}
              role="menuitemradio"
              aria-checked={option.value === value}
              selected={option.value === value}
              onSelect={() => onChange(option.value)}
            >
              {option.label}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      {note !== null && !compact && <span className="whitespace-nowrap text-content-caption leading-content-caption text-default-secondary">{note}</span>}
    </>
  );
};
