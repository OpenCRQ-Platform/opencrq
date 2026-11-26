import type { AssetCategory, SupportToPrimaryLinkRole, SupportToPrimaryLinkSource } from '@app/module/client';
import { inheritedCriteriaOfRoles } from '@app/module/client';
import { includesFolded } from '@app/utils/text-fold';
import { Chip, Icon, Text } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, Link } from '@tanstack/react-router';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { EditedSupportToPrimaryLink } from './support-to-primary-link-edit-sheet';
import type { AssetNameParts } from '../../../utils/asset-name-utils';
import { DebouncedSearchField } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { AssetName } from '../../../components/shared/asset-name';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { useConfirmationDialog, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { EmptyValue } from '../../../components/ui/empty-value';
import { getAssetCategoryLabel, resolveOptionFilter } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { useTenant } from '../../../providers/tenant-provider';
import { getLinkRoleLabel } from '../link-role-labels';
import { ANY_LINK_ROLE, linkRoleSortKey, linkRolesPresent } from '../link-roles-utils';
import { primaryAssetDependenciesListSearchSchema } from '../primary-asset-dependencies-list-search';
import { InheritedCriteriaLegend, InheritedCriteriaTiles, LinkRoleChips } from './link-role-display';
import { LinkRoleFilter } from './link-role-filter';
import { LinksFrame } from './links-frame';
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
  organizationId?: string | null,
  organizationName?: string | null,
}

interface SupportToPrimaryLinksCardProps {
  primaryAssetId?: string,
  supportingAssetId?: string,
  assetName: string,
  /** Drops the card's own title, for a page section that titles it. */
  bare?: boolean,
}

export const SupportToPrimaryLinksCard: FunctionComponent<SupportToPrimaryLinksCardProps> = ({
  primaryAssetId,
  supportingAssetId,
  assetName,
  bare,
}) => {
  const trpc = useTRPC();
  const { tenantId } = useTenant();
  const [editedLink, setEditedLink] = useState<EditedSupportToPrimaryLink | null>(null);
  const [localSearch, setLocalSearch] = useState('');
  const navigate = useNavigate();
  const confirmationDialog = useConfirmationDialog();
  const { filters, setFilters } = useUrlListFilters(primaryAssetDependenciesListSearchSchema);

  const { data: linksByPrimary } = useQuery(trpc.assetDependencies.getSupportToPrimaryLinksByPrimaryAssetId.queryOptions(
    { primaryAssetId: primaryAssetId! },
    { enabled: !!primaryAssetId },
  ));
  const { data: linksBySupporting } = useQuery(trpc.assetDependencies.getSupportToPrimaryLinksBySupportingAssetId.queryOptions(
    { supportingAssetId: supportingAssetId! },
    { enabled: !!supportingAssetId },
  ));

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
  const roleOptions = links === undefined ? undefined : linkRolesPresent(links);
  // Only a primary asset's page carries the role in its address.
  const role = primaryAssetId === undefined ? ANY_LINK_ROLE : resolveOptionFilter(filters.role, roleOptions, ANY_LINK_ROLE);
  // Only a primary asset's page carries the search in its address too.
  const search = primaryAssetId === undefined ? localSearch : filters.supportLinksSearch;
  const setSearch = (next: string): void => (primaryAssetId === undefined ? setLocalSearch(next) : setFilters({ supportLinksSearch: next }));
  const roleRows = role === ANY_LINK_ROLE ? links ?? [] : (links ?? []).filter((link) => link.roles.some((candidate) => candidate === role));
  const pendingLink = links?.find((link) => link.id === confirmationDialog.pendingId);
  const pendingRuleName = pendingLink?.source === 'rule' ? pendingLink.ruleName : null;

  const unnamedAsset = t`Unnamed asset`;
  const relatedAssetParts = (row: LinkRow): AssetNameParts => (primaryAssetId
    ? { name: row.supportingAssetName ?? null, derivedName: row.supportingAssetDerivedName ?? null }
    : { name: row.primaryAssetName ?? null, derivedName: null });
  const relatedAssetName = (row: LinkRow): string => assetNameText(relatedAssetParts(row), unnamedAsset);

  const rowTexts = (row: LinkRow): Array<string | null | undefined> => [
    relatedAssetName(row),
    row.supportingAssetCategoryId == null ? null : getAssetCategoryLabel(row.supportingAssetCategoryId),
    ...row.roles.map(getLinkRoleLabel),
    row.source === 'rule' ? row.ruleName : null,
    row.organizationName,
  ];
  const rows = search === '' ? roleRows : roleRows.filter((row) => rowTexts(row).some((text) => includesFolded(text, search)));

  const openEdit = (row: LinkRow) => {
    const related = relatedAssetName(row);
    setEditedLink({
      id: row.id,
      roles: row.roles,
      supportingAssetName: primaryAssetId ? related : assetName,
      primaryAssetName: primaryAssetId ? assetName : related,
    });
  };

  const openRelatedAsset = ({ original }: { original: LinkRow }): void => {
    if (primaryAssetId !== undefined && original.supportingAssetId !== undefined) {
      void navigate({
        to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId',
        params: { tenantId, supportingAssetId: original.supportingAssetId },
      });
    } else if (original.primaryAssetId !== undefined && original.organizationId != null) {
      void navigate({
        to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId',
        params: { tenantId, organizationId: original.organizationId, primaryAssetId: original.primaryAssetId },
      });
    }
  };

  const columns: Array<ColumnDefWithOptionsHeader<LinkRow, unknown>> = [
    {
      id: 'relatedAsset',
      header: t`Related Asset`,
      size: 320,
      accessorFn: relatedAssetName,
      cell: ({ row }): ReactElement => {
        const { name, derivedName } = relatedAssetParts(row.original);
        return <span className="block min-w-0 truncate font-medium"><AssetName name={name} derivedName={derivedName} /></span>;
      },
    },
    ...(primaryAssetId === undefined
      ? []
      : [{
        id: 'category',
        header: t`Category`,
        size: 160,
        accessorFn: (row: LinkRow) => (row.supportingAssetCategoryId == null ? '' : getAssetCategoryLabel(row.supportingAssetCategoryId)),
      }]),
    {
      id: 'roles',
      header: t`Role`,
      size: 260,
      accessorFn: (row) => linkRoleSortKey(row.roles),
      cell: ({ row }): ReactElement => <LinkRoleChips roles={row.original.roles} />,
    },
    {
      id: 'source',
      header: t`Linked by`,
      accessorFn: (row) => (row.source === 'rule' ? row.ruleName ?? '' : ''),
      size: 170,
      cell: ({ row }): ReactElement => {
        if (row.original.source !== 'rule') {
          return <span className="text-muted-foreground">{t`Manual`}</span>;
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
        id: 'organization',
        header: t`Risk scope`,
        size: 160,
        cell: ({ row }: { row: { original: LinkRow } }): ReactElement => (
          <span className="text-muted-foreground">{row.original.organizationName ?? <EmptyValue />}</span>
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
          <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-primary" />}>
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

  return (
    <>
      <LinksFrame bare={bare === true} title={t`Support-to-Primary Dependencies`}>
        <DataPageLayout
          data={rows}
          columns={columns}
          storageKey={primaryAssetId === undefined ? 'supporting-asset-primary-links' : 'primary-asset-support-links'}
          fixedColumnWidths
          onClickRow={openRelatedAsset}
          isLoading={links === undefined}
          emptyState={<p className="txt-sub-content text-default-secondary"><Trans>No dependency yet.</Trans></p>}
          leftHeaderContent={(
            <>
              <DebouncedSearchField
                placeholder={t`Search dependencies...`}
                value={search}
                onCommit={setSearch}
                clearLabel={t`Clear search`}
                className="w-80"
              />
              {primaryAssetId !== undefined && (
                <LinkRoleFilter roles={roleOptions ?? []} role={role} onChange={(next) => setFilters({ role: next })} />
              )}
            </>
          )}
          callerFilters={{
            active: search !== '' || role !== ANY_LINK_ROLE,
            onClearAll: () => (primaryAssetId === undefined ? setLocalSearch('') : setFilters({ supportLinksSearch: '', role: ANY_LINK_ROLE })),
          }}
        />
      </LinksFrame>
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
