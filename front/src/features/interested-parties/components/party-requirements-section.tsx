import { Button, Chip, Paper, Text } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import type { SectionView } from '../../primary-assets/primary-asset-page-list-search';
import type { GraphRequirement } from '../../requirements/requirements-graph-utils';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { formatList } from '../../../utils/format-list';
import { criteriaText } from '../../asset-dependencies/requirement-layer-labels';
import { businessResourceName } from '../../business-value-categories';
import { ChainGraphCard } from '../../primary-assets/components/chain-graph-card';
import { PrimaryAssetSection } from '../../primary-assets/components/primary-asset-section';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { UnlinkCell } from '../../requirements/components/unlink-cell';
import { brokenMap, withParties } from '../../requirements/requirement-page-utils';
import { buildRequirementsGraph, partyNodeId } from '../../requirements/requirements-graph-utils';
import { protectedCriteria } from '../../requirements/requirements-utils';
import { LinkPartyRequirementsDrawer } from './link-party-requirements-drawer';

interface PartyRequirementsSectionProps {
  party: { id: string, name: string },
  organizationId: string,
  chain: PrimaryAssetChain,
  owed: ReadonlyArray<GraphRequirement>,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
}

export const PartyRequirementsSection: FunctionComponent<PartyRequirementsSectionProps> = ({ party, organizationId, chain, owed, view, onViewChange }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const [linkOpen, setLinkOpen] = useState(false);
  const update = useMutation(trpc.requirements.updateRequirementLinks.mutationOptions({
    meta: { successMessage: msg`Requirement unlinked successfully.` },
  }));
  const owedIds = new Set(owed.map((requirement) => requirement.id));
  const candidates = chain.requirements.filter((requirement) => !owedIds.has(requirement.id));
  const isBroken = (requirement: GraphRequirement): boolean => (chain.brokenBy.get(requirement.id)?.length ?? 0) > 0;
  const statusLabel = (requirement: GraphRequirement): string => (isBroken(requirement) ? t`Broken` : t`Not broken`);
  const targetsText = (requirement: GraphRequirement): string => formatList([
    ...requirement.primaryAssets.map((asset) => asset.name),
    ...requirement.businessValueCategories.map(businessResourceName),
  ]);

  const columns: Array<ColumnDefWithOptionsHeader<GraphRequirement, unknown>> = [
    {
      id: 'name',
      header: t`Requirement`,
      size: 280,
      accessorFn: (row) => row.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.name} className="font-medium" />,
    },
    {
      id: 'criteria',
      header: t`Protects`,
      size: 260,
      accessorFn: (row) => criteriaText(protectedCriteria(row)),
      cell: ({ row }): ReactElement => (
        <div className="flex gap-1">
          {protectedCriteria(row.original).map((criterion) => <Chip key={criterion} label={securityCriterionLabel(criterion)} />)}
        </div>
      ),
    },
    {
      id: 'status',
      header: t`Status`,
      size: 120,
      accessorFn: (row) => (isBroken(row) ? 0 : 1),
      cell: ({ row }): ReactElement => <Chip label={statusLabel(row.original)} severity={isBroken(row.original) ? 'critical' : 'neutral'} />,
    },
    {
      id: 'targets',
      header: t`Targets`,
      size: 300,
      accessorFn: targetsText,
      cell: ({ row }): ReactElement => <CutText value={targetsText(row.original)} />,
    },
    {
      id: 'actions',
      header: '',
      size: 56,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <UnlinkCell
          label={t`Unlink from this interested party`}
          blockedReason={row.original.interestedParties.length <= 1 ? t`This is the requirement's only interested party: give it another one first` : undefined}
          pending={update.isPending}
          onUnlink={() => update.mutate({
            id: row.original.id,
            interestedPartyIds: row.original.interestedParties.map((owner) => owner.id).filter((id) => id !== party.id),
          })}
        />
      ),
    },
  ];

  const graphModel = withParties(
    buildRequirementsGraph(
      owed,
      chain.assets.map((asset) => ({ ...asset, businessValueCategories: [...asset.businessValueCategories] })),
      brokenMap(chain.brokenBy),
    ),
    [party],
    [...owedIds],
  );
  const emptyText = t`No requirement is owed to this interested party.`;

  return (
    <PrimaryAssetSection
      title={t`Requirements owed to it`}
      view={view}
      onViewChange={onViewChange}
      actions={<Button priority="secondary" onClick={() => setLinkOpen(true)}><Trans>Link requirements</Trans></Button>}
    >
      {view === 'list' && (
        <Paper>
          <TooltipHintProvider>
            <DataPageLayout
              data={[...owed]}
              columns={columns}
              storageKey="interested-party-page-requirements"
              fixedColumnWidths
              initialSorting={[{ id: 'name', desc: false }]}
              onClickRow={({ original }) => {
                void navigate({
                  to: '/$tenantId/{-$organizationId}/requirements/$requirementId',
                  params: { tenantId, organizationId, requirementId: original.id },
                });
              }}
              search={{
                placeholder: t`Search requirements...`,
                texts: (row) => [row.name, criteriaText(protectedCriteria(row)), statusLabel(row), targetsText(row)],
              }}
              emptyState={<Text variant="content-compact" className="text-default-secondary">{emptyText}</Text>}
            />
          </TooltipHintProvider>
        </Paper>
      )}
      {view === 'graph' && (
        <ChainGraphCard
          instanceKey="interested-party-page:requirements"
          markedNodeId={partyNodeId(party.id)}
          organizationId={organizationId}
          model={graphModel}
          arrowsLegend={t`The arrows follow an outage from the primary assets the requirements cover to the interested party they are owed to.`}
          emptyState={<p className="text-default-secondary">{emptyText}</p>}
        />
      )}
      <LinkPartyRequirementsDrawer open={linkOpen} onClose={() => setLinkOpen(false)} partyId={party.id} partyName={party.name} candidates={candidates} />
    </PrimaryAssetSection>
  );
};
