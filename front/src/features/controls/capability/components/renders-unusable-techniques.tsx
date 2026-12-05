import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { HighlightedTechnique } from '../../../../components/shared/ttp-matrix-cell';
import type { RendersUnusableLink } from '../types/capability';
import { DashboardGroup } from '../../../../components/shared';
import { DataPageWithTtpMatrix } from '../../../../components/ui/data-page-layout';
import { unusableDurationLabel } from '../ui/unusable-duration-label';

type RendersUnusableRow = RendersUnusableLink & { id: string };

/** The techniques of the control's renders-unusable links, on the matrix and the table its Prevention and Detection use. */
export const RendersUnusableTechniques: FunctionComponent<{ links: Array<RendersUnusableLink> }> = ({ links }) => {
  const navigate = useNavigate();
  const rows: Array<RendersUnusableRow> = links.map((link) => ({ ...link, id: link.techniqueId }));

  const columns: Array<ColumnDefWithOptionsHeader<RendersUnusableRow, unknown>> = [
    {
      id: 'techniqueExternalId',
      accessorKey: 'techniqueExternalId',
      header: t`Technique`,
      size: 320,
      cell: ({ row }) => (
        <span>
          <Text as="span" variant="content-compact" className="font-mono text-default-secondary">{row.original.techniqueExternalId}</Text>
          {' '}{row.original.techniqueName}
        </span>
      ),
    },
    {
      id: 'unusableDuration',
      accessorKey: 'unusableDuration',
      header: t`Unreadable`,
      size: 320,
      cell: ({ row }) => unusableDurationLabel(row.original.unusableDuration),
    },
  ];

  const highlightedTechniques: Array<HighlightedTechnique> = links.map((link) => ({
    id: link.techniqueId,
    color: 'green',
    categoryLabel: t`Renders unusable`,
    tooltipExtra: [{ label: t`Unreadable`, value: unusableDurationLabel(link.unusableDuration) }],
  }));

  return (
    <DashboardGroup icon="layout-grid" title={t`Techniques`}>
      <DataPageWithTtpMatrix
        data={rows}
        columns={columns}
        storageKey="capability-techniques-renders-unusable"
        highlightedTechniques={highlightedTechniques}
        defaultColor="green"
        defaultView="matrix"
        onClickRow={(row) => {
          void navigate({
            to: '/$tenantId/{-$organizationId}/settings/taxonomies/mitre-attack/techniques/$techniqueExternalId',
            params: (prev) => ({ tenantId: prev.tenantId!, techniqueExternalId: row.original.techniqueExternalId }),
          });
        }}
      />
    </DashboardGroup>
  );
};
