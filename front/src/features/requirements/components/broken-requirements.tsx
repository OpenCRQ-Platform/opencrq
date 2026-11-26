import { Chip } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';

/** Renders nothing when the scenario breaks no requirement. */
export const BrokenRequirements: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { tenantId } = useTenant();
  const { organizationId } = useParams({ strict: false });
  const { data: broken } = useQuery(trpc.requirements.getBrokenRequirements.queryOptions({ riskScenarioId }));
  if (!broken || broken.length === 0) {
    return null;
  }

  type BrokenRow = (typeof broken)[number];
  const columns: Array<ColumnDefWithOptionsHeader<BrokenRow, unknown>> = [
    {
      id: 'name',
      header: t`Requirement`,
      size: 320,
      accessorFn: (row) => row.name,
      cell: ({ row }): ReactElement => (
        <Link
          to="/$tenantId/{-$organizationId}/requirements/$requirementId"
          params={{ tenantId, organizationId, requirementId: row.original.id }}
          className="font-medium text-primary hover:underline"
        >
          {row.original.name}
        </Link>
      ),
    },
    {
      id: 'interestedParty',
      header: t`Interested party`,
      accessorFn: (row) => interestedPartiesText(row.interestedParties),
    },
    {
      id: 'lossDrivers',
      header: t`Loss drivers opened when broken`,
      enableSorting: false,
      accessorFn: (row) => row.lossDrivers.map((driver) => driver.name).join(', '),
      cell: ({ row }): ReactElement => (row.original.lossDrivers.length === 0
        ? <EmptyValue />
        : (
          <div className="flex flex-wrap gap-1">
            {row.original.lossDrivers.map((driver) => <Chip key={driver.id} label={driver.name} />)}
          </div>
        )),
    },
  ];

  return (
    <div className="flex basis-full flex-col gap-2">
      <span className="txt-sub-content text-muted-foreground">
        <Trans>Requirements it breaks</Trans>
      </span>
      <DataPageLayout
        data={broken}
        columns={columns}
        storageKey="risk-scenario-broken-requirements"
        initialSorting={[{ id: 'name', desc: false }]}
        search={{
          placeholder: t`Search requirements...`,
          texts: (row) => [row.name, interestedPartiesText(row.interestedParties), ...row.lossDrivers.map((driver) => driver.name)],
        }}
      />

    </div>
  );
};
