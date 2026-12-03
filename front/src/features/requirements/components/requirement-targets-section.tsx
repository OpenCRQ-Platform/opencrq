import { Button, Paper, Text } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { RequirementGraphLink } from '../../asset-dependencies/primary-asset-graph-utils';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import type { SectionView } from '../../primary-assets/primary-asset-page-list-search';
import type { GraphRequirement } from '../requirements-graph-utils';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { targetingWay } from '../../asset-dependencies/requirement-layer-labels';
import { ChainGraphCard } from '../../primary-assets/components/chain-graph-card';
import { PrimaryAssetSection } from '../../primary-assets/components/primary-asset-section';
import { requirementTargets } from '../requirement-reach-utils';
import { brokenMap, targetCount } from '../requirement-page-utils';
import { buildRequirementsGraph, requirementNodeId } from '../requirements-graph-utils';
import { ManageRequirementTargetsDrawer } from './manage-requirement-targets-drawer';
import { UnlinkCell } from './unlink-cell';

interface RequirementTargetsSectionProps {
  requirement: GraphRequirement,
  organizationId: string,
  chain: PrimaryAssetChain,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
}

/** The primary assets the requirement covers, named or carrying a business resource it targets. */
export const RequirementTargetsSection: FunctionComponent<RequirementTargetsSectionProps> = ({ requirement, organizationId, chain, view, onViewChange }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const [manageOpen, setManageOpen] = useState(false);
  const unlink = useMutation(trpc.requirements.unlinkPrimaryAsset.mutationOptions({
    meta: { successMessage: msg`Primary asset unlinked successfully.` },
  }));
  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const nameOf = (assetId: string): string => names.get(assetId) ?? '';
  const rows = requirementTargets(chain.model, requirement.id);
  const isLastTarget = targetCount(requirement) <= 1;

  const columns: Array<ColumnDefWithOptionsHeader<RequirementGraphLink, unknown>> = [
    {
      id: 'name',
      header: t`Primary asset`,
      size: 320,
      accessorFn: (row) => nameOf(row.target),
      cell: ({ row }): ReactElement => <CutText value={nameOf(row.original.target)} className="font-medium" />,
    },
    {
      id: 'targeted',
      header: t`Targeted`,
      size: 360,
      accessorFn: (row) => targetingWay(row),
      cell: ({ row }): ReactElement => <CutText value={targetingWay(row.original)} />,
    },
    {
      id: 'actions',
      header: '',
      size: 56,
      enableSorting: false,
      cell: ({ row }): ReactElement | null => (row.original.direct
        ? (
          <UnlinkCell
            label={t`Unlink from this requirement`}
            blockedReason={isLastTarget ? t`This asset is the requirement's only target: give it another one first` : undefined}
            pending={unlink.isPending}
            onUnlink={() => unlink.mutate({ primaryAssetId: row.original.target, requirementId: requirement.id })}
          />
        )
        : null),
    },
  ];

  const graphModel = buildRequirementsGraph(
    [requirement],
    chain.assets.map((asset) => ({ ...asset, businessValueCategories: [...asset.businessValueCategories] })),
    brokenMap(chain.brokenBy),
  );

  return (
    <PrimaryAssetSection
      title={t`Targets`}
      view={view}
      onViewChange={onViewChange}
      actions={<Button priority="secondary" onClick={() => setManageOpen(true)}><Trans>Manage targets</Trans></Button>}
    >
      {view === 'list' && (
        <Paper>
          <TooltipHintProvider>
            <DataPageLayout
              data={rows}
              columns={columns}
              storageKey="requirement-page-targets"
              fixedColumnWidths
              initialSorting={[{ id: 'name', desc: false }]}
              onClickRow={({ original }) => {
                void navigate({
                  to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
                  params: { tenantId, organizationId, primaryAssetId: original.target },
                });
              }}
              search={{ placeholder: t`Search primary assets...`, texts: (row) => [nameOf(row.target), targetingWay(row)] }}
              emptyState={<Text variant="content-compact" className="text-default-secondary"><Trans>It covers no primary asset of the risk scope.</Trans></Text>}
            />
          </TooltipHintProvider>
        </Paper>
      )}
      {view === 'graph' && (
        <ChainGraphCard
          instanceKey="requirement-page:targets"
          markedNodeId={requirementNodeId(requirement.id)}
          organizationId={organizationId}
          model={graphModel}
          arrowsLegend={t`The arrows follow an outage from the primary assets it covers, through the business resources they carry, to the requirement.`}
          emptyState={<p className="text-default-secondary"><Trans>It covers no primary asset of the risk scope.</Trans></p>}
        />
      )}
      <ManageRequirementTargetsDrawer open={manageOpen} onClose={() => setManageOpen(false)} requirement={requirement} organizationId={organizationId} />
    </PrimaryAssetSection>
  );
};
