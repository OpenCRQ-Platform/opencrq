import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { Icon, Text } from '@filigran/design-system';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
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
  const navigate = useNavigate();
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
      size: 200,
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
      size: 480,
      accessorFn: (link) => assetNameText({ name: link.relatedAssetName, derivedName: link.relatedAssetDerivedName }, unnamedAsset),
      cell: ({ row }): ReactElement => (
        <span className="block min-w-0 truncate font-medium">
          <AssetName name={row.original.relatedAssetName} derivedName={row.original.relatedAssetDerivedName} />
        </span>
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
          fixedColumnWidths
          onClickRow={({ original }) => {
            void navigate({
              to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId',
              params: { tenantId, supportingAssetId: original.relatedAssetId },
            });
          }}
          isLoading={links === undefined}
          search={{
            placeholder: t`Search dependencies...`,
            texts: (link) => [
              assetNameText({ name: link.relatedAssetName, derivedName: link.relatedAssetDerivedName }, unnamedAsset),
              link.direction === 'provides' ? t`Provides` : t`Depends on`,
            ],
          }}
          emptyState={<Text variant="content-compact" className="text-default-secondary"><Trans>No dependency yet.</Trans></Text>}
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
