import { Icon, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCategory, CatalogueEdgeFunction } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { CheckRef } from '../check-ref';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { HighlightedTechnique } from '../../../components/shared';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import { CutText, TooltipHintProvider, TtpMatrixView } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';
import { usePersistedView } from '../../../hooks/utils/use-persisted-view';
import { useTRPC } from '../../../lib';
import { edgeFunctionLabel } from '../../controls/capability/ui/function-badge';
import { AssetTechniqueReadingDrawer } from '../../supporting-assets/components/asset-technique-reading-drawer';
import { tacticNamesByTechnique } from '../attack-groups-utils';
import { checkRefInput } from '../check-ref';
import { DossierCardFooter, dossierLinkClassName } from './configuration-check-cards';
import { MonoChip } from './mono-chip';
import { SectionLabel } from './section-label';

const VIEWS = ['list', 'matrix'] as const;
type TechniquesView = typeof VIEWS[number];

interface TechniqueRow {
  id: string,
  mitreTechniqueId: string,
  externalId: string,
  name: string,
  tactics: string,
  function: CatalogueEdgeFunction,
}

const columns = (): Array<ColumnDefWithOptionsHeader<TechniqueRow, unknown>> => [
  { id: 'externalId', accessorKey: 'externalId', header: t`ID`, size: 120, cell: ({ row }): ReactElement => <MonoChip>{row.original.externalId}</MonoChip> },
  { id: 'name', accessorKey: 'name', header: t`Technique`, size: 280, cell: ({ row }): ReactElement => <CutText value={row.original.name} /> },
  { id: 'tactics', accessorKey: 'tactics', header: t`Tactics`, size: 280, cell: ({ row }): ReactElement => <CutText value={row.original.tactics} /> },
  {
    id: 'function',
    accessorFn: (row) => edgeFunctionLabel(row.function),
    header: t`Function`,
    size: 240,
    cell: ({ row }): ReactElement => <CutText value={edgeFunctionLabel(row.original.function)} />,
  },
];

interface MisconfigurationTechniquesCardProps {
  tenantId: string,
  checkRef: CheckRef,
  supportingAssetId: string,
  categoryId: AssetCategory,
  assetName: string,
}

/**
 * The techniques the enabled measurement rules say this misconfiguration opens, each through one
 * function of the rule's control or layer. A row opens the technique's reading on the asset.
 */
export const MisconfigurationTechniquesCard: FunctionComponent<MisconfigurationTechniquesCardProps> = ({
  tenantId,
  checkRef,
  supportingAssetId,
  categoryId,
  assetName,
}) => {
  const trpc = useTRPC();
  const { view, setView } = usePersistedView<TechniquesView>('misconfiguration-finding-ttps', 'list', VIEWS);
  const [drawer, setDrawer] = useState<{ id: string, open: boolean } | null>(null);
  const { data: techniques } = useQuery(trpc.measurementRules.getMisconfigurationTechniques.queryOptions(checkRefInput(checkRef)));
  const { data: matrix } = useQuery(trpc.mitreAttack.getMatrix.queryOptions());
  const tactics = matrix === undefined ? new Map<string, Array<string>>() : tacticNamesByTechnique(matrix);
  const rows = (techniques ?? []).map((technique): TechniqueRow => ({
    id: `${technique.mitreTechniqueId}:${technique.function}`,
    mitreTechniqueId: technique.mitreTechniqueId,
    externalId: technique.techniqueExternalId,
    name: technique.name,
    tactics: (tactics.get(technique.mitreTechniqueId) ?? []).join(', '),
    function: technique.function,
  }));
  const highlighted: Array<HighlightedTechnique> = [...new Set(rows.map((row) => row.mitreTechniqueId))].map((id) => ({
    id,
    color: 'red',
    categoryLabel: rows.filter((row) => row.mitreTechniqueId === id).map((row) => edgeFunctionLabel(row.function)).join(' · '),
    renderLink: ({ className, children }) => (
      <button type="button" className={`${className} text-left`} onClick={() => setDrawer({ id, open: true })}>
        {children}
      </button>
    ),
  }));
  const viewItems: Array<IconButtonGroupItem<TechniquesView>> = [
    { value: 'list', icon: <Icon name="list" size={16} />, tooltip: t`List view` },
    { value: 'matrix', icon: <Icon name="columns-3" size={16} />, tooltip: t`Matrix view` },
  ];
  const isEmpty = techniques !== undefined && techniques.length === 0;

  return (
    <TooltipHintProvider>
      <div className="flex flex-col gap-2">
        <div className="flex min-h-8 items-center justify-between gap-4">
          <SectionLabel>{t`ATT&CK techniques`}</SectionLabel>
          {!isEmpty && <IconButtonGroup items={viewItems} value={view} onChange={setView} />}
        </div>
        <Paper elevation={1} className="flex flex-col gap-4 p-6">
          {view === 'matrix' && !isEmpty
            ? <TtpMatrixView highlightedTechniques={highlighted} filterHighlightedOnly expandHighlightedSubTechniques />
            : (
              <DataPageLayout
                data={rows}
                columns={columns()}
                storageKey="misconfiguration-finding-techniques"
                isLoading={techniques === undefined}
                hidePagination
                fixedColumnWidths
                initialSorting={[{ id: 'externalId', desc: false }]}
                onClickRow={({ original }) => setDrawer({ id: original.mitreTechniqueId, open: true })}
              />
            )}
          {isEmpty && (
            <>
              <Text variant="content-compact" className="text-default-secondary">
                <Trans>No measurement rule names a technique this misconfiguration opens.</Trans>
              </Text>
              <DossierCardFooter>
                <Link to="/$tenantId/{-$organizationId}/settings/engine/measurement-rules" params={{ tenantId }} className={dossierLinkClassName}>
                  <Trans>See the mapping rules</Trans>
                </Link>
              </DossierCardFooter>
            </>
          )}
        </Paper>
        <AssetTechniqueReadingDrawer
          supportingAssetId={supportingAssetId}
          categoryId={categoryId}
          assetName={assetName}
          mitreTechniqueId={drawer?.id ?? null}
          open={drawer?.open === true}
          onClose={() => setDrawer((current) => (current === null ? null : { ...current, open: false }))}
        />
      </div>
    </TooltipHintProvider>
  );
};
