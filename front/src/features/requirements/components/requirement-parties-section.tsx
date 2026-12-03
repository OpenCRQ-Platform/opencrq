import { Button, Paper, Text } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import type { SectionView } from '../../primary-assets/primary-asset-page-list-search';
import type { GraphRequirement } from '../requirements-graph-utils';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { ChainGraphCard } from '../../primary-assets/components/chain-graph-card';
import { PrimaryAssetSection } from '../../primary-assets/components/primary-asset-section';
import { brokenMap, requirementNode, withParties } from '../requirement-page-utils';
import { requirementNodeId } from '../requirements-graph-utils';
import { ManageRequirementPartiesDrawer } from './manage-requirement-parties-drawer';
import { UnlinkCell } from './unlink-cell';

interface PartyRow {
  id: string,
  name: string,
  description: string | null,
  requirementCount: number | null,
}

interface RequirementPartiesSectionProps {
  requirement: GraphRequirement,
  organizationId: string,
  chain: PrimaryAssetChain,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
}

export const RequirementPartiesSection: FunctionComponent<RequirementPartiesSectionProps> = ({ requirement, organizationId, chain, view, onViewChange }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const [manageOpen, setManageOpen] = useState(false);
  const { data: parties } = useQuery(trpc.interestedParties.getInterestedParties.queryOptions({ organizationId }));
  const update = useMutation(trpc.requirements.updateRequirementLinks.mutationOptions({
    meta: { successMessage: msg`Interested party unlinked successfully.` },
  }));
  const stored = new Map((parties ?? []).map((party) => [party.id, party]));
  const rows: Array<PartyRow> = requirement.interestedParties.map((party) => ({
    ...party,
    description: stored.get(party.id)?.description ?? null,
    requirementCount: stored.get(party.id)?.requirementCount ?? null,
  }));
  const isOnlyParty = rows.length <= 1;

  const columns: Array<ColumnDefWithOptionsHeader<PartyRow, unknown>> = [
    {
      id: 'name',
      header: t`Interested party`,
      size: 280,
      accessorFn: (row) => row.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.name} className="font-medium" />,
    },
    {
      id: 'requirementCount',
      header: t`Requirements owed`,
      size: 160,
      accessorFn: (row) => row.requirementCount ?? -1,
      cell: ({ row }): ReactElement => (row.original.requirementCount === null
        ? <EmptyValue />
        : <span className="tabular-nums">{row.original.requirementCount}</span>),
    },
    {
      id: 'description',
      header: t`Description`,
      size: 420,
      accessorFn: (row) => row.description ?? '',
      cell: ({ row }): ReactElement => (row.original.description === null ? <EmptyValue /> : <CutText value={row.original.description} />),
    },
    {
      id: 'actions',
      header: '',
      size: 56,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <UnlinkCell
          label={t`Unlink from this requirement`}
          blockedReason={isOnlyParty ? t`This is the requirement's only interested party: give it another one first` : undefined}
          pending={update.isPending}
          onUnlink={() => update.mutate({
            id: requirement.id,
            interestedPartyIds: requirement.interestedParties.map((party) => party.id).filter((id) => id !== row.original.id),
          })}
        />
      ),
    },
  ];

  const broken = brokenMap(chain.brokenBy);
  const graphModel = withParties({ nodes: [requirementNode(requirement, broken, 0)], edges: [] }, requirement.interestedParties, [requirement.id]);

  return (
    <PrimaryAssetSection
      title={t`Interested parties`}
      view={view}
      onViewChange={onViewChange}
      actions={<Button priority="secondary" onClick={() => setManageOpen(true)}><Trans>Manage interested parties</Trans></Button>}
    >
      {view === 'list' && (
        <Paper>
          <TooltipHintProvider>
            <DataPageLayout
              data={rows}
              columns={columns}
              storageKey="requirement-page-parties"
              fixedColumnWidths
              initialSorting={[{ id: 'name', desc: false }]}
              onClickRow={({ original }) => {
                void navigate({
                  to: '/$tenantId/{-$organizationId}/interested-parties/$interestedPartyId',
                  params: { tenantId, organizationId, interestedPartyId: original.id },
                });
              }}
              search={{ placeholder: t`Search interested parties...`, texts: (row) => [row.name, row.description ?? ''] }}
              emptyState={<Text variant="content-compact" className="text-default-secondary"><Trans>It is owed to no interested party.</Trans></Text>}
            />
          </TooltipHintProvider>
        </Paper>
      )}
      {view === 'graph' && (
        <ChainGraphCard
          instanceKey="requirement-page:parties"
          markedNodeId={requirementNodeId(requirement.id)}
          organizationId={organizationId}
          model={graphModel}
          arrowsLegend={t`The arrows follow the requirement to the interested parties it is owed to.`}
          emptyState={<p className="text-default-secondary"><Trans>It is owed to no interested party.</Trans></p>}
        />
      )}
      <ManageRequirementPartiesDrawer open={manageOpen} onClose={() => setManageOpen(false)} requirement={requirement} organizationId={organizationId} />
    </PrimaryAssetSection>
  );
};
