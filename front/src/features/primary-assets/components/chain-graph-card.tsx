import { Paper, Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { useNavigate } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import type { ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { RequirementsGraphModel, RequirementsGraphNode, RequirementsLinkKind } from '../../requirements/requirements-graph-utils';
import { requirementsLinkKindFadedIds } from '../../requirements/requirements-graph-utils';
import { requirementsLinkRows } from '../../requirements/components/requirements-link-legend';
import { useTenant } from '../../../providers/tenant-provider';
import { RequirementsGraph } from '../../requirements/components/requirements-graph';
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
}

/** A section graph of the primary asset page: the asset, what an outage of it travels along, and where it lands. */
export const ChainGraphCard: FunctionComponent<ChainGraphCardProps> = ({ organizationId, model, arrowsLegend, emptyState, instanceKey }) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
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

  const nodeActions = (node: RequirementsGraphNode): Array<ColumnGraphNodeAction> => {
    switch (node.kind) {
      case 'requirement': {
        const requirementId = node.requirement.id;
        return [{
          id: 'open',
          label: t`Open the requirement`,
          icon: <ArrowUpRight className="size-4" />,
          onSelect: () => void navigate({ to: '/$tenantId/{-$organizationId}/requirements/$requirementId', params: { tenantId, organizationId, requirementId } }),
        }];
      }
      case 'asset': {
        const assetId = node.asset.id;
        return [{
          id: 'open',
          label: t`Open the asset`,
          icon: <ArrowUpRight className="size-4" />,
          onSelect: () => void navigate({ to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId', params: { tenantId, organizationId, primaryAssetId: assetId } }),
        }];
      }
      case 'party': {
        const interestedPartyId = node.party.id;
        return [{
          id: 'open',
          label: t`Open the interested party`,
          icon: <ArrowUpRight className="size-4" />,
          onSelect: () => void navigate({ to: '/$tenantId/{-$organizationId}/interested-parties/$interestedPartyId', params: { tenantId, organizationId, interestedPartyId } }),
        }];
      }
      case 'scenario': {
        const riskScenarioId = node.scenario.id;
        return [{
          id: 'open',
          label: t`Open the risk scenario`,
          icon: <ArrowUpRight className="size-4" />,
          onSelect: () => void navigate({ to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', params: { tenantId, organizationId, riskScenarioId } }),
        }];
      }
      case 'resource':
        return [];
    }
  };

  return (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      <div className="@container relative flex min-h-0 flex-1 flex-col">
        <RequirementsGraph
          instanceKey={instanceKey}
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
          nodeActions={nodeActions}
          hops={hops}
          onHopsChange={setHops}
          fadedIds={fadedIds.size === 0 ? undefined : fadedIds}
          toolbar={{ legend: { sections: [{ id: 'links', title: t`Links`, rows: [...requirementsLinkRows(model, fadedLinkKinds, toggleLinkKind), { id: 'arrow', label: arrowsLegend }] }] } }}
          status={{ emptyState }}
        />
      </div>
    </Paper>
  );
};
