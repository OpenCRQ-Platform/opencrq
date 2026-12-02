import { Paper, Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { RequirementsGraphModel, RequirementsLinkKind } from '../../requirements/requirements-graph-utils';
import { requirementsLinkKindFadedIds } from '../../requirements/requirements-graph-utils';
import { requirementsLinkRows } from '../../requirements/components/requirements-link-legend';
import { entityTypesLegendSection } from '../../../components/shared/graph-entity-render';
import { useGraphActionContext } from '../../../components/shared/use-graph-action-context';
import { RequirementsGraph, requirementsGraphEntity } from '../../requirements/components/requirements-graph';
import { useSectionGraphGrowth } from './primary-asset-section';

const GRAPH_HEIGHT = 520;

interface ChainGraphCardProps {
  organizationId: string,
  /** `null` while what it is built from loads. */
  model: RequirementsGraphModel | null,
  /** How to read the arrows, said in the legend. */
  arrowsLegend: string,
  emptyState: ReactNode,
  /** Names this card among the others of its page, so that its display choices, its view and its hidden nodes are its own. */
  instanceKey: string,
  /** The node the page is about, by its graph id. */
  markedNodeId?: string,
}

/** A section graph of the primary asset page: the asset, what an outage of it travels along, and where it lands. */
export const ChainGraphCard: FunctionComponent<ChainGraphCardProps> = ({ organizationId, model, arrowsLegend, emptyState, instanceKey, markedNodeId }) => {
  const actionContext = useGraphActionContext({ surface: 'primary-asset-chain', organizationId });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const growth = useSectionGraphGrowth();
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [hops, setHops] = useState<FocusHops>('all');
  const [fadedLinkKinds, setFadedLinkKinds] = useState<ReadonlySet<RequirementsLinkKind>>(new Set());

  // The overlay covers the page, so the key that leaves every other overlay has to leave this one.
  useEffect(() => {
    if (!isFullScreen) {
      return;
    }
    const leave = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setIsFullScreen(false);
      }
    };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [isFullScreen]);

  if (model === null) {
    return <Paper className="flex justify-center p-10"><Spinner /></Paper>;
  }

  const toggleLinkKind = (kind: RequirementsLinkKind): void => {
    const next = new Set(fadedLinkKinds);
    if (!next.delete(kind)) {
      next.add(kind);
    }
    setFadedLinkKinds(next);
  };
  const fadedIds = requirementsLinkKindFadedIds(model, fadedLinkKinds);

  return (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      <div className="@container relative flex min-h-0 flex-1 flex-col">
        <RequirementsGraph
          instanceKey={instanceKey}
          markedNodeId={markedNodeId}
          model={model}
          selectedId={selectedId}
          onSelect={setSelectedId}
          fitSignal={fitSignal}
          isFullScreen={isFullScreen}
          onToggleFullScreen={() => {
            setIsFullScreen((current) => !current);
            setFitSignal((signal) => signal + 1);
          }}
          height={isFullScreen ? undefined : GRAPH_HEIGHT + growth}
          actionContext={actionContext}
          opensEntityPanel={() => true}
          hops={hops}
          onHopsChange={setHops}
          fadedIds={fadedIds.size === 0 ? undefined : fadedIds}
          toolbar={{
            legend: {
              sections: [
                entityTypesLegendSection(model.nodes.map((node) => requirementsGraphEntity(model, node))),
                { id: 'links', title: t`Links`, rows: [...requirementsLinkRows(model, fadedLinkKinds, toggleLinkKind), { id: 'arrow', label: arrowsLegend }] },
              ],
            },
          }}
          status={{ emptyState }}
        />
      </div>
    </Paper>
  );
};
