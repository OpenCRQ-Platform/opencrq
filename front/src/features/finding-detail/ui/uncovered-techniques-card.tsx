import { t } from '@lingui/core/macro';
import type { AssetCategory } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { CutText } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { getAssetCategoryLabel } from '../../../utils';
import { DossierCardFooter, dossierLinkClassName } from './configuration-check-cards';
import { DossierCard } from './dossier-card';
import { MonoChip } from './mono-chip';

type UncoveredTechnique = { externalId: string, name: string | null };

type TechniqueRow = UncoveredTechnique & { id: string };

const techniqueColumns = (): Array<ColumnDefWithOptionsHeader<TechniqueRow, unknown>> => [
  { id: 'externalId', header: t`ID`, size: 120, cell: ({ row }): ReactElement => <MonoChip>{row.original.externalId}</MonoChip> },
  {
    id: 'name',
    header: t`Technique`,
    size: 380,
    cell: ({ row }): ReactElement => <CutText value={row.original.name ?? row.original.externalId} />,
  },
];

/** The techniques in reach that no creditable control stands on, and where a declaration closes them. */
export const UncoveredTechniquesCard: FunctionComponent<{
  techniques: Array<UncoveredTechnique>,
  tenantId: string,
  categoryId: AssetCategory,
}> = ({ techniques, tenantId, categoryId }) => {
  const categoryLabel = getAssetCategoryLabel(categoryId);
  return (
    <DossierCard label={t`Nothing stands on these`}>
      <DataPageLayout
        data={techniques.map((technique) => ({ ...technique, id: technique.externalId }))}
        columns={techniqueColumns()}
        storageKey="finding-uncovered-techniques"
        enableSorting={false}
        hidePagination
        fixedColumnWidths
      />
      <DossierCardFooter>
        <Link
          to="/$tenantId/{-$organizationId}/settings/taxonomies/supporting-asset-categories/$categoryId"
          params={{ tenantId, categoryId }}
          className={dossierLinkClassName}
        >
          {t`Declare a control on the ${categoryLabel} family`}
        </Link>
      </DossierCardFooter>
    </DossierCard>
  );
};
