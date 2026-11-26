import { Button, Chip, IconButton, Paper } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Unlink } from 'lucide-react';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import type { RequirementCriterion } from '../../requirements/requirements-utils';
import type { PageRequirementRow, RequirementLink } from '../primary-asset-page-utils';
import type { SectionView } from '../primary-asset-page-list-search';
import { TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { PrimaryAssetGraphCard } from '../../asset-dependencies/components/primary-asset-graph-card';
import { criteriaText } from '../../asset-dependencies/requirement-layer-labels';
import { ANY_RESOURCE_TYPE } from '../../asset-dependencies/primary-to-primary-links-utils';
import { dependencyGraphViews } from '../../asset-dependencies/graph-view-options';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';
import { RequirementDrawer } from '../../requirements/components/requirement-drawer';
import { securityCriterionLabel } from '../primary-asset-fields-labels';
import { alongRequirementPaths, directRequirementIds, reachedAssetIds } from '../primary-asset-page-utils';
import { LinkRequirementsDrawer } from './link-requirements-drawer';
import { PrimaryAssetSection, SectionGraphGrowth } from './primary-asset-section';

const linkLabel = (link: RequirementLink): string => {
  switch (link) {
    case 'direct':
      return t({ message: 'Direct', context: 'a requirement naming the asset' });
    case 'resource':
      return t`Through a business resource`;
    case 'through':
      return t`Through links`;
  }
};

interface PrimaryAssetRequirementsSectionProps {
  primaryAssetId: string,
  primaryAssetName: string,
  organizationId: string,
  chain: PrimaryAssetChain,
  rows: ReadonlyArray<PageRequirementRow>,
  /** The path of each primary asset an outage of this one reaches, by asset id. */
  hitPaths: ReadonlyMap<string, ReadonlyArray<string>>,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
  onShowBlastRadius: (assetIds: Array<string>, reach: FocusHops) => void,
}

/** The requirements an outage of the asset puts at stake, the ones naming it managed here. */
export const PrimaryAssetRequirementsSection: FunctionComponent<PrimaryAssetRequirementsSectionProps> = ({
  primaryAssetId,
  primaryAssetName,
  organizationId,
  chain,
  rows,
  hitPaths,
  view,
  onViewChange,
  onShowBlastRadius,
}) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const [linkOpen, setLinkOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [hiddenStrengths, setHiddenStrengths] = useState<Array<PrimaryToPrimaryLinkStrength>>([]);
  const [hiddenCriteria, setHiddenCriteria] = useState<Array<RequirementCriterion>>([]);
  const [resourceType, setResourceType] = useState(ANY_RESOURCE_TYPE);
  const [hops, setHops] = useState<FocusHops>('all');
  const unlink = useMutation(trpc.requirements.unlinkPrimaryAsset.mutationOptions({
    meta: { successMessage: msg`Requirement unlinked successfully.` },
  }));

  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const nameOf = (assetId: string | null): string => (assetId === null ? '' : names.get(assetId) ?? '');
  const direct = directRequirementIds(rows);
  const candidates = chain.requirements.filter((requirement) => !direct.has(requirement.id));
  const partiesOf = (row: PageRequirementRow): string => interestedPartiesText(row.entry.node.requirement.interestedParties);

  const columns: Array<ColumnDefWithOptionsHeader<PageRequirementRow, unknown>> = [
    {
      id: 'name',
      header: t`Requirement`,
      size: 260,
      accessorFn: (row) => row.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.name} className="font-medium" />,
    },
    {
      id: 'link',
      header: t({ message: 'Link', context: 'how a requirement reaches the asset' }),
      size: 190,
      accessorFn: (row) => linkLabel(row.link),
      cell: ({ row }): ReactElement => <Chip label={linkLabel(row.original.link)} severity={row.original.link === 'direct' ? 'info' : 'neutral'} />,
    },
    {
      id: 'hops',
      header: t`Hops`,
      size: 70,
      accessorFn: (row) => row.hops,
      cell: ({ row }): ReactElement => <span className="tabular-nums">{row.original.hops}</span>,
    },
    {
      id: 'through',
      header: t`Reached through`,
      size: 180,
      accessorFn: (row) => nameOf(row.throughAssetId),
      cell: ({ row }): ReactElement => (row.original.throughAssetId === null ? <EmptyValue /> : <CutText value={nameOf(row.original.throughAssetId)} />),
    },
    {
      id: 'interestedParty',
      header: t`Interested party`,
      size: 150,
      accessorFn: partiesOf,
      cell: ({ row }): ReactElement => <CutText value={partiesOf(row.original)} />,
    },
    {
      id: 'criteria',
      header: t`Protects`,
      size: 190,
      accessorFn: (row) => criteriaText(row.entry.node.criteria),
      cell: ({ row }): ReactElement => (
        <div className="flex gap-1">
          {row.original.entry.node.criteria.map((criterion) => <Chip key={criterion} label={securityCriterionLabel(criterion)} />)}
        </div>
      ),
    },
    {
      id: 'status',
      header: t`Status`,
      size: 110,
      accessorFn: (row) => (row.entry.node.broken ? 0 : 1),
      cell: ({ row }): ReactElement => (row.original.entry.node.broken
        ? <Chip label={t`Broken`} severity="critical" />
        : <Chip label={t`At stake`} severity="neutral" />),
    },
    {
      id: 'actions',
      header: '',
      size: 56,
      enableSorting: false,
      cell: ({ row }): ReactElement | null => {
        if (row.original.link !== 'direct') {
          return null;
        }
        const button = (
          <IconButton
            priority="tertiary"
            size="sm"
            icon={<Unlink className="size-4" />}
            aria-label={t`Unlink from this asset`}
            disabled={row.original.isLastTarget || unlink.isPending}
            onClick={(event) => {
              event.stopPropagation();
              unlink.mutate({ primaryAssetId, requirementId: row.original.id });
            }}
          />
        );
        return (
          <div className="flex justify-end" onClick={(event) => event.stopPropagation()}>
            <TooltipHint hint={row.original.isLastTarget ? t`This asset is the requirement's only target: edit the requirement to give it another one first` : t`Unlink from this asset`}>
              <span className="inline-flex">{button}</span>
            </TooltipHint>
          </div>
        );
      },
    },
  ];

  const keptIds = reachedAssetIds(primaryAssetId, rows, hitPaths);

  return (
    <PrimaryAssetSection
      title={t`Requirements at stake`}
      view={view}
      onViewChange={onViewChange}
      actions={(
        <>
          <Button priority="secondary" onClick={() => setLinkOpen(true)}><Trans>Link requirements</Trans></Button>
          <Button priority="secondary" onClick={() => setCreateOpen(true)}><Trans>New requirement</Trans></Button>
        </>
      )}
    >
      {view === 'list' && (
        <Paper>
          <TooltipHintProvider>
            <DataPageLayout
              data={[...rows]}
              columns={columns}
              storageKey="primary-asset-requirements"
              fixedColumnWidths
              onClickRow={({ original }) => {
                void navigate({
                  to: '/$tenantId/{-$organizationId}/requirements/$requirementId',
                  params: { tenantId, organizationId, requirementId: original.id },
                });
              }}
              search={{
                placeholder: t`Search requirements...`,
                texts: (row) => [row.name, linkLabel(row.link), nameOf(row.throughAssetId), partiesOf(row), criteriaText(row.entry.node.criteria)],
              }}
              emptyState={(
                <p className="txt-sub-content text-default-secondary">
                  <Trans>No requirement covers this asset or the assets depending on it.</Trans>
                </p>
              )}
            />
          </TooltipHintProvider>
        </Paper>
      )}
      {view === 'graph' && (
        <SectionGraphGrowth>
          {(growth) => (
            <PrimaryAssetGraphCard
              extraHeight={growth}
              organizationId={organizationId}
              assets={chain.assets}
              keptIds={keptIds}
              keepsLink={alongRequirementPaths(rows, hitPaths)}
              keepsViewInAddress={false}
              hiddenStrengths={hiddenStrengths}
              onHiddenStrengthsChange={setHiddenStrengths}
              resourceType={resourceType}
              onResourceTypeChange={setResourceType}
              requirementsLayer
              onRequirementsLayerChange={() => undefined}
              hiddenCriteria={hiddenCriteria}
              onHiddenCriteriaChange={setHiddenCriteria}
              views={dependencyGraphViews('columns', () => undefined, { views: ['columns'] })}
              onShowBlastRadius={onShowBlastRadius}
              focusHops={{ value: hops, onChange: setHops }}
              focusOn={[primaryAssetId]}
              onClearFilters={() => {
                setHiddenStrengths([]);
                setHiddenCriteria([]);
                setResourceType(ANY_RESOURCE_TYPE);
                setHops('all');
              }}
            />
          )}
        </SectionGraphGrowth>
      )}
      <LinkRequirementsDrawer
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        primaryAssetId={primaryAssetId}
        primaryAssetName={primaryAssetName}
        candidates={candidates}
      />
      <RequirementDrawer organizationId={organizationId} primaryAssetIds={[primaryAssetId]} open={createOpen} onClose={() => setCreateOpen(false)} />
    </PrimaryAssetSection>
  );
};
