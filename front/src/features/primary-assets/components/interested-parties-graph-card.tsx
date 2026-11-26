import { Paper, Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useEffect, useState } from 'react';
import type { ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { PartyChainRow, RequirementsGraphNode } from '../../requirements/requirements-graph-utils';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { RequirementsGraph } from '../../requirements/components/requirements-graph';
import { buildInterestedPartiesGraph } from '../../requirements/requirements-graph-utils';

const GRAPH_HEIGHT = 520;

interface InterestedPartiesGraphCardProps {
  primaryAssetId: string,
  organizationId: string,
  chain: PrimaryAssetChain,
  rows: ReadonlyArray<PartyChainRow>,
  /** The path of each primary asset an outage of this one reaches, by asset id. */
  hitPaths: ReadonlyMap<string, ReadonlyArray<string>>,
}

/** From the asset to the requirements at stake and on to the parties they are owed to. */
export const InterestedPartiesGraphCard: FunctionComponent<InterestedPartiesGraphCardProps> = ({ primaryAssetId, organizationId, chain, rows, hitPaths }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [hops, setHops] = useState<FocusHops>('all');
  const { data: requirements } = useQuery(trpc.requirements.getRequirements.queryOptions({ organizationId }));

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

  if (requirements === undefined) {
    return <Paper className="flex justify-center p-10"><Spinner /></Paper>;
  }
  const assets = chain.assets.map((asset) => ({ ...asset, businessValueCategories: [...asset.businessValueCategories] }));
  const model = buildInterestedPartiesGraph(
    primaryAssetId,
    rows,
    requirements,
    assets,
    hitPaths,
    new Map([...chain.brokenBy].map(([id, scenarios]) => [id, [...scenarios]])),
  );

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
        const partyId = node.party.id;
        return [{
          id: 'open',
          label: t`Show the requirements owed to it`,
          icon: <ArrowUpRight className="size-4" />,
          onSelect: () => void navigate({ to: '/$tenantId/{-$organizationId}/requirements', params: { tenantId, organizationId }, search: { party: partyId } }),
        }];
      }
      case 'resource':
      case 'scenario':
        return [];
    }
  };

  return (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      <div className="@container relative flex min-h-0 flex-1 flex-col">
        <RequirementsGraph
          model={model}
          selectedId={selectedId}
          onSelect={setSelectedId}
          fitSignal={fitSignal}
          isFullScreen={isFullScreen}
          onToggleFullScreen={() => {
            setIsFullScreen((current) => !current);
            setFitSignal((signal) => signal + 1);
          }}
          height={isFullScreen ? undefined : GRAPH_HEIGHT}
          nodeActions={nodeActions}
          hops={hops}
          onHopsChange={setHops}
          toolbar={{
            legend: {
              sections: [{
                id: 'links',
                title: t`Links`,
                rows: [{ id: 'arrow', label: t`The arrows follow an outage of this asset, through the assets depending on it, to the requirements and the parties they are owed to.` }],
              }],
            },
          }}
          status={{
            emptyState: <p className="text-default-secondary"><Trans>No requirement at stake is owed to an interested party.</Trans></p>,
          }}
        />
      </div>
    </Paper>
  );
};
