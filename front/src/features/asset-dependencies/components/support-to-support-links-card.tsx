import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { Icon, Text } from '@filigran/design-system';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { useConfirmationDialog } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { SectionCard } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { assetNameText } from '../../../utils/asset-name-utils';

interface UnifiedLink {
  id: string,
  direction: 'provides' | 'depends',
  relatedAssetId: string,
  relatedAssetName: string | null,
  relatedAssetDerivedName: string | null,
}

interface SupportToSupportLinksCardProps {
  assetId: string,
}

export const SupportToSupportLinksCard: FunctionComponent<SupportToSupportLinksCardProps> = ({ assetId }) => {
  const trpc = useTRPC();
  const { tenantId } = useTenant();
  const confirmationDialog = useConfirmationDialog();

  const { data: links } = useQuery(trpc.assetDependencies.getSupportToSupportLinks.queryOptions({ assetId }));

  const deleteLinks = useMutation(trpc.assetDependencies.deleteSupportToSupportLinks.mutationOptions({
    meta: { successMessage: msg`Dependency deleted successfully.` },
  }));

  const handleDeleteConfirm = () => {
    const id = confirmationDialog.confirm();
    if (id) {
      deleteLinks.mutate([id]);
    }
  };

  const unnamedAsset = t`Unnamed asset`;
  const columns: Array<ColumnDefWithOptionsHeader<UnifiedLink, unknown>> = [
    {
      id: 'relationship',
      header: t`Relationship`,
      accessorFn: (link) => (link.direction === 'provides' ? t`Provides` : t`Depends on`),
      cell: ({ row }): ReactElement => {
        const arrow = row.original.direction === 'provides' ? '→' : '←';
        const label = row.original.direction === 'provides' ? t`Provides` : t`Depends on`;
        return (
          <span className="flex items-center gap-1.5">
            <Text as="span" variant="content-base" className="text-muted-foreground">{arrow}</Text>
            <span>{label}</span>
          </span>
        );
      },
    },
    {
      id: 'relatedAsset',
      header: t`Related Asset`,
      accessorFn: (link) => assetNameText({ name: link.relatedAssetName, derivedName: link.relatedAssetDerivedName }, unnamedAsset),
      cell: ({ row }): ReactElement => (
        <Link
          to="/$tenantId/{-$organizationId}/assets/$supportingAssetId"
          params={{ tenantId, supportingAssetId: row.original.relatedAssetId }}
          className="font-medium text-primary hover:underline"
        >
          <AssetName name={row.original.relatedAssetName} derivedName={row.original.relatedAssetDerivedName} />
        </Link>
      ),
    },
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
      <SectionCard title={t`Support-to-Support Dependencies`}>
        <DataPageLayout
          data={links ?? []}
          columns={columns}
          storageKey="support-to-support-links"
          isLoading={links === undefined}
          search={{
            placeholder: t`Search dependencies...`,
            texts: (link) => [
              assetNameText({ name: link.relatedAssetName, derivedName: link.relatedAssetDerivedName }, unnamedAsset),
              link.direction === 'provides' ? t`Provides` : t`Depends on`,
            ],
          }}
          emptyState={<p className="txt-sub-content text-default-secondary"><Trans>No dependency yet.</Trans></p>}
        />
      </SectionCard>

      <DeleteConfirmDialog
        open={confirmationDialog.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            confirmationDialog.cancel();
          }
        }}
        onConfirm={handleDeleteConfirm}
        title={<Trans>Delete dependency</Trans>}
        description={<Trans>Are you sure you want to delete this dependency? This action cannot be undone.</Trans>}
      />
    </>
  );
};
