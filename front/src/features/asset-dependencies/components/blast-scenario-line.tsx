import { Button, Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { ArrowLeft, Plus, X } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useEffect, useRef } from 'react';
import { columnGraphPanel } from '../../../components/shared/column-graph';
import { splitFailingChips } from '../blast-scenario-utils';

export interface ScenarioChip {
  id: string,
  name: string,
  /** The ink the asset has on the drawing. */
  color: string,
}

interface BlastScenarioLineProps {
  /** The answer, said first: how many assets fail and how many fall. */
  headline: string,
  /** What else the scenario holds, each a short statement under the headline. */
  details: ReadonlyArray<string>,
  chips: ReadonlyArray<ScenarioChip>,
  onRemove: (id: string) => void,
  onAdd: () => void,
  onClearAll: () => void,
  /** The view the scenario was reached from, named in the button that goes back to it. */
  backLabel?: string,
  /** Laid over the top of the canvas, which the framing keeps the drawing clear of; else in the flow. */
  isOverCanvas: boolean,
  /** Called when the line changes size over the canvas, which leaves the framing clear of the wrong room. */
  onResize?: () => void,
}

const removeLabel = (name: string): string => t`Remove ${name} from the failing assets`;

/** The scenario the blast radius draws, said in the graph's own frame: what fails, what falls, and how to change it. */
export const BlastScenarioLine: FunctionComponent<BlastScenarioLineProps> = ({
  headline,
  details,
  chips,
  onRemove,
  onAdd,
  onClearAll,
  backLabel,
  isOverCanvas,
  onResize,
}) => {
  const { shown, more } = splitFailingChips(chips);
  const lineRef = useRef<HTMLDivElement>(null);
  const onResizeRef = useRef(onResize);
  useEffect(() => {
    onResizeRef.current = onResize;
  });
  useEffect(() => {
    const line = lineRef.current;
    if (!isOverCanvas || line === null) {
      return undefined;
    }
    let measured = line.offsetHeight + line.offsetWidth;
    const observer = new ResizeObserver(() => {
      const next = line.offsetHeight + line.offsetWidth;
      if (next !== measured) {
        measured = next;
        onResizeRef.current?.();
      }
    });
    observer.observe(line);
    return () => observer.disconnect();
  }, [isOverCanvas]);
  // eslint-disable-next-line lingui/no-unlocalized-strings -- CSS classes, not copy
  const frame = 'z-10 flex w-fit max-w-[calc(100%-24px)] flex-col gap-1 rounded-lg border border-elevation-subtle-soft bg-[var(--fds-bg-elevation-default-layer-1)] px-3 py-2';
  return (
    <div
      ref={lineRef}
      {...(isOverCanvas ? columnGraphPanel : {})}
      aria-label={t`Failing assets`}
      role="group"
      className={isOverCanvas ? `absolute left-3 top-3 ${frame}` : `m-3 ${frame}`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="m-0 font-medium text-default-primary">{headline}</p>
        {shown.map((chip) => (
          <Text as="span" key={chip.id} variant="content-compact" className="flex items-center gap-1.5 rounded-full border border-elevation-subtle-soft py-0.5 pl-2.5 pr-1.5 text-default-primary">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: chip.color }} />
            <span className="max-w-[180px] truncate" title={chip.name}>{chip.name}</span>
            <button
              type="button"
              aria-label={removeLabel(chip.name)}
              className="flex size-5 items-center justify-center rounded-full border-0 bg-transparent text-default-secondary hover:bg-hover"
              onClick={() => onRemove(chip.id)}
            >
              <X className="size-3" aria-hidden />
            </button>
          </Text>
        ))}
        {more.length > 0 && (
          <Menu modal={false}>
            <MenuTrigger asChild>
              <Text
                as="button"
                variant="content-compact"
                type="button"
                aria-label={t`Show the other failing assets`}
                className="rounded-full border border-elevation-subtle-soft bg-transparent px-2.5 py-0.5 text-default-primary hover:bg-hover"
              >
                +{more.length}
              </Text>
            </MenuTrigger>
            <MenuContent align="start">
              <MenuLabel><Trans>Other failing assets</Trans></MenuLabel>
              {more.map((chip) => (
                <MenuItem
                  key={chip.id}
                  endIcon={<X className="size-3.5" aria-hidden />}
                  aria-label={removeLabel(chip.name)}
                  onSelect={(event) => {
                    event.preventDefault();
                    onRemove(chip.id);
                  }}
                >
                  <span className="block max-w-[260px] truncate" title={chip.name}>{chip.name}</span>
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        )}
        <Button priority="tertiary" size="sm" startIcon={<Plus className="size-3.5" aria-hidden />} onClick={onAdd}>
          <Trans>Add</Trans>
        </Button>
        <Button priority="tertiary" size="sm" onClick={onClearAll}>
          <Trans>Clear all</Trans>
        </Button>
        {backLabel !== undefined && (
          <Button priority="secondary" size="sm" startIcon={<ArrowLeft className="size-3.5" aria-hidden />} onClick={onClearAll}>
            <Trans>Back to {backLabel}</Trans>
          </Button>
        )}
      </div>
      {details.length > 0 && <Text variant="content-compact" className="m-0 text-default-secondary">{details.join(' · ')}</Text>}
    </div>
  );
};
