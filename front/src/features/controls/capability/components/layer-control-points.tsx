import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { ControlPoint } from '../utils/control-points-utils';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { useTRPC } from '../../../../lib';
import { formatDateMinute } from '../../../../utils';
import { RunResult } from '../ui/run-result';
import { controlPointRowId } from '../utils/control-points-utils';

type Row = ControlPoint & { id: string };

/** The control points measuring a layer, each opening its drawer on the control's Control points tab. */
export const LayerControlPoints: FunctionComponent<{ controlId: string, layerId: string }> = ({ controlId, layerId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { data, isPending, isError } = useQuery(trpc.controlCapabilities.getControlPoints.queryOptions({ capabilityId: layerId }));

  if (isError) {
    return (
      <Text variant="content-compact" role="alert" className="text-default-secondary">
        <Trans>The control points of this layer could not be read.</Trans>
      </Text>
    );
  }

  const columns: Array<ColumnDefWithOptionsHeader<Row, unknown>> = [
    { id: 'name', header: t`Control point`, size: 240, cell: ({ row }): ReactElement => <span className="block min-w-0 truncate">{row.original.name}</span> },
    {
      id: 'lastRun',
      header: t`Last run`,
      size: 170,
      cell: ({ row }): ReactElement => {
        const lastRunAt = row.original.lastRunAt ?? row.original.lastRun?.ranAt ?? null;
        return lastRunAt === null ? <EmptyValue /> : <span>{formatDateMinute(lastRunAt)}</span>;
      },
    },
    { id: 'result', header: t`Last result`, size: 200, cell: ({ row }): ReactElement => <RunResult result={row.original.lastRun} /> },
  ];

  return (
    <DataPageLayout
      data={(data ?? []).map((point) => ({ ...point, id: controlPointRowId(point) }))}
      columns={columns}
      storageKey="layer-control-points"
      isLoading={isPending}
      enableSorting={false}
      hideToolbar
      fixedColumnWidths
      onClickRow={(row) => {
        void navigate({
          to: '/$tenantId/{-$organizationId}/controls/$controlId/control-points',
          params: (prev) => ({ tenantId: prev.tenantId!, organizationId: prev.organizationId, controlId }),
          search: { point: row.original.id },
        });
      }}
      emptyState={(
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No OpenAEV scenario measures this layer.</Trans>
        </Text>
      )}
    />
  );
};
