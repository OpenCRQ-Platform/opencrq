import { Button, Icon, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { DEPENDENCY_GRAPH_DEFAULT_DEPTH } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { useId, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { usePersistedView } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { buildDependencyGraph } from '../dependency-graph-utils';
import { GapIcon } from '../../../components/ui/gap-icon';
import { DependencyGraphCard, DependencyGraphDepthSelect } from './dependency-graph-card';
import { ManagePrimaryAssetDependenciesDrawer } from './manage-dependencies-drawer';
import { SupportToPrimaryLinksCard } from './support-to-primary-links-card';

interface PrimaryAssetDependenciesCardProps {
  primaryAssetId: string,
  primaryAssetName: string,
}

export const PrimaryAssetDependenciesCard: FunctionComponent<PrimaryAssetDependenciesCardProps> = ({
  primaryAssetId,
  primaryAssetName,
}) => {
  const trpc = useTRPC();
  const { view, setView } = usePersistedView<'graph' | 'list'>('primary-asset-dependencies', 'graph', ['graph', 'list']);
  const [depth, setDepth] = useState(DEPENDENCY_GRAPH_DEFAULT_DEPTH);
  const [manageOpen, setManageOpen] = useState(false);
  const titleId = useId();

  const { data, isError } = useQuery(trpc.assetDependencies.getPrimaryAssetDependencyGraph.queryOptions(
    { primaryAssetId, depth },
    // The list below runs its own query, and this one costs a walk per level.
    { enabled: view === 'graph' },
  ));

  const unnamedAsset = t`Unnamed asset`;
  const internet = t`Internet`;
  /** Kept stable because the graph hands it to a simulation that owns the node objects it holds. */
  // eslint-disable-next-line no-restricted-syntax -- see above: the model's identity is the simulation's state.
  const model = useMemo(
    () => (data
      ? buildDependencyGraph([{ id: primaryAssetId, name: primaryAssetName }], data, { unnamedAsset, internet })
      : null),
    [data, primaryAssetId, primaryAssetName, unnamedAsset, internet],
  );

  const viewItems: Array<IconButtonGroupItem<'graph' | 'list'>> = [
    { value: 'graph', icon: <Icon name="network" size={16} />, tooltip: t`Graph view` },
    { value: 'list', icon: <Icon name="list" size={16} />, tooltip: t`List view` },
  ];

  const toolbar = (
    <>
      <IconButtonGroup items={viewItems} value={view} onChange={setView} />
      {view === 'graph' && <DependencyGraphDepthSelect depth={depth} onDepthChange={setDepth} />}
    </>
  );

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Text variant="content-compact" id={titleId}><Trans>Business dependencies</Trans></Text>
        <Button priority="tertiary" size="sm" startIcon={<Icon name="pencil" size={16} />} onClick={() => setManageOpen(true)}>
          <Trans>Edit</Trans>
        </Button>
      </div>

      {view === 'list' && <SupportToPrimaryLinksCard primaryAssetId={primaryAssetId} assetName={primaryAssetName} toolbar={toolbar} />}
      {view === 'graph' && isError && (
        <Paper className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">{toolbar}</div>
          <div className="flex flex-col items-center gap-4 p-[48px_24px]">
            <GapIcon name="server-off" size={24} className="text-default-secondary" />
            <div className="text-center">
              <Text as="p" variant="title-sm" className="font-medium">
                <Trans>Failed to load the dependency graph</Trans>
              </Text>
              <Text variant="content-compact" className="text-default-secondary">
                <Trans>An error occurred while computing the dependency chain. Please try again.</Trans>
              </Text>
            </div>
          </div>
        </Paper>
      )}
      {view === 'graph' && !isError && (
        <DependencyGraphCard
          model={model}
          depth={depth}
          onDepthChange={setDepth}
          currentAssetId={primaryAssetId}
          toolbar={toolbar}
          emptyState={(
            <>
              <p className="text-default-secondary">
                <Trans>No dependency is declared for {primaryAssetName}.</Trans>
              </p>
              <Button priority="secondary" onClick={() => setManageOpen(true)}>
                <Trans>Manage dependencies</Trans>
              </Button>
            </>
          )}
        />
      )}

      <ManagePrimaryAssetDependenciesDrawer
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        primaryAssetId={primaryAssetId}
        primaryAssetName={primaryAssetName}
      />
    </section>
  );
};
