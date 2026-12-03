import { Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { createContext, use, useId, useRef, useState } from 'react';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import type { SectionView } from '../primary-asset-page-list-search';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { RESIZE_KEY_STEP, resizedGraphGrowth } from '../primary-asset-section-utils';

const GraphGrowthContext = createContext(0);

/** The pixels the reader dragged a section's graph taller by, 0 outside a section or before any drag. */
export const useSectionGraphGrowth = (): number => use(GraphGrowthContext);

/** For a graph built by the section's own component, which sits outside the context the section provides. */
export const SectionGraphGrowth: FunctionComponent<{ children: (growth: number) => ReactNode }> = ({ children }) => children(useSectionGraphGrowth());

interface PrimaryAssetSectionProps {
  title: string,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
  /** Beside the view switch: what the section lets the reader change. */
  actions?: ReactNode,
  /** A graph view reads how much taller to draw itself from `useSectionGraphGrowth` or `SectionGraphGrowth`. */
  children: ReactNode,
}

/**
 * One concern of a detail page, read as a list or as a graph of that concern alone. In the graph
 * view, its bottom edge drags the graph taller.
 */
export const PrimaryAssetSection: FunctionComponent<PrimaryAssetSectionProps> = ({ title, view, onViewChange, actions, children }) => {
  const titleId = useId();
  const drag = useRef<{ pointerY: number, graphGrowth: number } | null>(null);
  const [graphGrowth, setGraphGrowth] = useState(0);
  const viewItems: Array<IconButtonGroupItem<SectionView>> = [
    { value: 'list', icon: <Icon name="list" size={16} className="h-4 w-4" />, tooltip: t`List view` },
    { value: 'graph', icon: <Icon name="network" size={16} className="h-4 w-4" />, tooltip: t`Graph view` },
  ];

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerY: event.clientY, graphGrowth };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (drag.current !== null) {
      setGraphGrowth(resizedGraphGrowth(drag.current.graphGrowth, event.clientY - drag.current.pointerY));
    }
  };
  const onPointerUp = (): void => {
    drag.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = { ArrowDown: RESIZE_KEY_STEP, ArrowUp: -RESIZE_KEY_STEP }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      setGraphGrowth(resizedGraphGrowth(graphGrowth, step));
    }
  };

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <div className="flex min-h-9 items-center justify-between gap-4">
        <Text variant="title-md" as="h2" id={titleId} className="m-0">{title}</Text>
        <div className="flex items-center gap-3">
          {actions}
          <IconButtonGroup items={viewItems} value={view} onChange={onViewChange} />
        </div>
      </div>
      <div className="flex flex-col">
        <GraphGrowthContext value={graphGrowth}>{children}</GraphGrowthContext>
        {view === 'graph' && (
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label={t`Resize the section`}
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
            className="group flex h-4 cursor-ns-resize touch-none items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--fds-border-input-focus)]"
          >
            <span className="h-1 w-10 rounded-full bg-[color:var(--fds-text-default-secondary)] group-hover:bg-[color:var(--fds-text-default-primary)]" />
          </div>
        )}
      </div>
    </section>
  );
};
