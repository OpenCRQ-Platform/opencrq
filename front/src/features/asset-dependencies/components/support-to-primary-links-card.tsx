import type { AssetCategory, SecurityCriterion, SecurityNeedLevel, SupportToPrimaryLinkRole, SupportToPrimaryLinkSource } from '@app/module/client';
import { inheritedCriteriaOfRoles } from '@app/module/client';
import { Chip, Icon, Paper, Text } from '@filigran/design-system';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { getSortedRowModel } from '@tanstack/react-table/legacy';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import type { EditedSupportToPrimaryLink } from './support-to-primary-link-edit-sheet';
import type { AssetNameParts } from '../../../utils/asset-name-utils';
import { DataTable, DataTableHeadBarOptions } from '../../../components/legacy-ui';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { AssetName } from '../../../components/shared/asset-name';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { useConfirmationDialog } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { SectionCard } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { getAssetCategoryLabel } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { withTextAwareSorting } from '../../../utils/table-sorting-utils';
import { useTenant } from '../../../providers/tenant-provider';
import { getDataTableI18nKey } from '../../../components/ui/data-table-i18n';
import { AssetCriticalityChip } from '../../supporting-assets/components/asset-chips';
import { InheritedCriteriaLegend, InheritedCriteriaTiles, LinkRoleChips, PassedLevels } from './link-role-display';
import { SupportToPrimaryLinkEditSheet } from './support-to-primary-link-edit-sheet';

interface LinkRow {
  id: string,
  roles: Array<SupportToPrimaryLinkRole>,
  source: SupportToPrimaryLinkSource,
  ruleName: string | null,
  supportingAssetId?: string,
  supportingAssetName?: string | null,
  supportingAssetDerivedName?: string | null,
  supportingAssetCategoryId?: AssetCategory | null,
  primaryAssetId?: string,
  primaryAssetName?: string | null,
  organizationName?: string | null,
  passes?: Record<SecurityCriterion, SecurityNeedLevel | null>,
}

interface SupportToPrimaryLinksCardProps {
  primaryAssetId?: string,
  supportingAssetId?: string,
  assetName: string,
  /** Controls set above the table, in a card of its own with no caption, for a page whose own card titles it. */
  toolbar?: ReactNode,
}

export const SupportToPrimaryLinksCard: FunctionComponent<SupportToPrimaryLinksCardProps> = ({
  primaryAssetId,
  supportingAssetId,
  assetName,
  toolbar,
}) => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { tenantId } = useTenant();
  const [editedLink, setEditedLink] = useState<EditedSupportToPrimaryLink | null>(null);
  const navigate = useNavigate();
  const confirmationDialog = useConfirmationDialog();

  const { data: linksByPrimary } = useQuery(trpc.assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId.queryOptions(
    { primaryAssetId: primaryAssetId! },
    { enabled: !!primaryAssetId },
  ));
  const { data: linksBySupporting } = useQuery(trpc.assetDependencies.getSupportToPrimaryLinksBySupportingAssetId.queryOptions(
    { supportingAssetId: supportingAssetId! },
    { enabled: !!supportingAssetId },
  ));

  const { data: criticalityDetails } = useQuery(trpc.supportingAssets.getCriticalityDetails.queryOptions(
    { id: supportingAssetId! },
    { enabled: !!supportingAssetId },
  ));
  const derivedLevel = criticalityDetails?.businessContext.level ?? null;

  const deleteLinks = useMutation(trpc.assetDependencies.deleteSupportToPrimaryLinks.mutationOptions({
    meta: { successMessage: msg`Dependency deleted successfully.` },
  }));

  const handleDeleteConfirm = () => {
    const id = confirmationDialog.confirm();
    if (id) {
      deleteLinks.mutate([id]);
    }
  };

  const links = (primaryAssetId ? linksByPrimary : linksBySupporting) as Array<LinkRow> | undefined;
  const pendingLink = links?.find((link) => link.id === confirmationDialog.pendingId);
  const pendingRuleName = pendingLink?.source === 'rule' ? pendingLink.ruleName : null;

  const unnamedAsset = t`Unnamed asset`;
  const relatedAssetParts = (row: LinkRow): AssetNameParts => (primaryAssetId
    ? { name: row.supportingAssetName ?? null, derivedName: row.supportingAssetDerivedName ?? null }
    : { name: row.primaryAssetName ?? null, derivedName: null });
  const relatedAssetName = (row: LinkRow): string => assetNameText(relatedAssetParts(row), unnamedAsset);

  const openEdit = (row: LinkRow) => {
    const related = relatedAssetName(row);
    setEditedLink({
      id: row.id,
      roles: row.roles,
      supportingAssetName: primaryAssetId ? related : assetName,
      primaryAssetName: primaryAssetId ? assetName : related,
    });
  };

  const columns: Array<ColumnDefWithOptionsHeader<LinkRow, unknown>> = [
    {
      id: 'relatedAsset',
      header: t`Related Asset`,
      accessorFn: relatedAssetName,
      cell: ({ row }): ReactElement => {
        const { supportingAssetCategoryId } = row.original;
        const { name, derivedName } = relatedAssetParts(row.original);
        return (
          <span className="flex flex-col">
            <AssetName name={name} derivedName={derivedName} />
            {supportingAssetCategoryId != null && (
              <Text as="span" variant="content-compact" className="text-default-secondary">
                {getAssetCategoryLabel(supportingAssetCategoryId)}
              </Text>
            )}
          </span>
        );
      },
    },
    {
      id: 'roles',
      header: t`Role`,
      cell: ({ row }): ReactElement => <LinkRoleChips roles={row.original.roles} />,
    },
    {
      id: 'source',
      header: t`Linked by`,
      accessorFn: (row) => (row.source === 'rule' ? row.ruleName ?? '' : ''),
      size: 170,
      cell: ({ row }): ReactElement => {
        if (row.original.source !== 'rule') {
          return <span className="text-default-secondary">{t`Manual`}</span>;
        }
        const ruleName = row.original.ruleName ?? t`deleted rule`;
        // Cut to the cell: the design system Chip shows a cut label whole in its own tooltip.
        return <Chip label={t`Rule: ${ruleName}`} severity="info" className="min-w-0 max-w-full" />;
      },
    },
    {
      id: 'inheritedCriteria',
      header: (): ReactElement => (
        <span className="flex items-center gap-1.5">
          {t`Inherited criteria`}
          <InheritedCriteriaLegend />
        </span>
      ),
      size: 170,
      cell: ({ row }): ReactElement => <InheritedCriteriaTiles criteria={inheritedCriteriaOfRoles(row.original.roles)} />,
    },
    ...(supportingAssetId
      ? [{
        id: 'passes',
        header: t`Passes`,
        size: 220,
        enableSorting: false,
        cell: ({ row }: { row: { original: LinkRow } }): ReactElement => (row.original.passes ? <PassedLevels passes={row.original.passes} /> : <EmptyValue />),
      }, {
        id: 'organization',
        header: t`Risk scope`,
        cell: ({ row }: { row: { original: LinkRow } }): ReactElement => (
          <span className="text-default-secondary">{row.original.organizationName ?? <EmptyValue />}</span>
        ),
      }]
      : []),
    {
      id: 'actions',
      header: '',
      size: 50,
      cell: ({ row }): ReactElement => (
        <div
          className="flex items-center justify-end"
          onClick={(e) => e.stopPropagation()}
        >
          <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-filigran-brand-primary" />}>
            <IconActionsItem onClick={() => openEdit(row.original)}>
              {t`Edit`}
            </IconActionsItem>
            <IconActionsItem onClick={() => confirmationDialog.requestConfirmation(row.original.id)}>
              {t`Delete`}
            </IconActionsItem>
          </IconActions>
        </div>
      ),
    },
  ];

  const handleClickRow = async (row: { original: LinkRow }) => {
    if (primaryAssetId && row.original.supportingAssetId) {
      void navigate({
        to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId',
        params: { tenantId, supportingAssetId: row.original.supportingAssetId },
      });
    } else if (supportingAssetId && row.original.primaryAssetId) {
      try {
        const primaryAsset = await queryClient.query(trpc.primaryAssets.getPrimaryAsset.queryOptions({ id: row.original.primaryAssetId }));
        if (primaryAsset) {
          void navigate({
            to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
            params: { tenantId, organizationId: primaryAsset.organizationId, primaryAssetId: row.original.primaryAssetId },
          });
        }
      } catch {
        // Navigation failure is non-critical
      }
    }
  };

  const table = (
    <DataTable
      i18nKey={getDataTableI18nKey()}
      data={links ?? []}
      columns={withTextAwareSorting(columns)}
      toolbar={(
        <div className="flex items-center justify-end gap-2">
          <DataTableHeadBarOptions />
        </div>
      )}
      tableOptions={{
        getSortedRowModel: getSortedRowModel(),
      }}
      onClickRow={handleClickRow}
    />
  );

  return (
    <>
      {toolbar === undefined
        ? (
          <SectionCard
            title={t`Support-to-Primary Dependencies`}
            headerAction={derivedLevel === null ? undefined : (
              <span className="flex items-center gap-1.5">
                <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Derived criticality</Trans></Text>
                <AssetCriticalityChip criticality={derivedLevel} />
              </span>
            )}
          >
            {table}
          </SectionCard>
        )
        : (
          <Paper className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">{toolbar}</div>
            {table}
          </Paper>
        )}
      <SupportToPrimaryLinkEditSheet link={editedLink} onClose={() => setEditedLink(null)} />

      <DeleteConfirmDialog
        open={confirmationDialog.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            confirmationDialog.cancel();
          }
        }}
        onConfirm={handleDeleteConfirm}
        title={<Trans>Delete dependency</Trans>}
        description={pendingRuleName === null
          ? <Trans>Are you sure you want to delete this dependency? This action cannot be undone.</Trans>
          : <Trans>The rule “{pendingRuleName}” wrote this dependency. Once you delete it, the rule never links these two assets again.</Trans>}
      />
    </>
  );
};
