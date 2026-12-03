import { Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import { useNavigate, useParams } from '@tanstack/react-router';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { TooltipHintProvider } from '../../../components/shared';
import { CutText } from '../../../components/ui/cut-text';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';

/** Renders nothing when the scenario breaks no requirement. */
export const BrokenRequirements: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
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
      size: 340,
      accessorFn: (row) => row.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.name} className="font-medium" />,
    },
    {
      id: 'interestedParty',
      header: t`Interested party`,
      size: 200,
      accessorFn: (row) => interestedPartiesText(row.interestedParties),
      cell: ({ row }): ReactElement => <CutText value={interestedPartiesText(row.original.interestedParties)} />,
    },
    {
      id: 'lossDrivers',
      header: t`Loss drivers opened when broken`,
      size: 360,
      enableSorting: false,
      accessorFn: (row) => row.lossDrivers.map((driver) => driver.name).join(', '),
      cell: ({ row }): ReactElement => (row.original.lossDrivers.length === 0
        ? <EmptyValue />
        : (
          <div className="flex gap-1">
            {row.original.lossDrivers.map((driver) => <Chip key={driver.id} label={driver.name} />)}
          </div>
        )),
    },
  ];

  return (
    <div className="flex basis-full flex-col gap-2">
      <Text as="span" variant="content-compact" className="text-muted-foreground">
        <Trans>Requirements it breaks</Trans>
      </Text>
      <TooltipHintProvider>
        <DataPageLayout
          data={broken}
          columns={columns}
          storageKey="risk-scenario-broken-requirements"
          fixedColumnWidths
          onClickRow={({ original }) => {
            void navigate({
              to: '/$tenantId/{-$organizationId}/requirements/$requirementId',
              params: { tenantId, organizationId, requirementId: original.id },
            });
          }}
          initialSorting={[{ id: 'name', desc: false }]}
          search={{
            placeholder: t`Search requirements...`,
            texts: (row) => [row.name, interestedPartiesText(row.interestedParties), ...row.lossDrivers.map((driver) => driver.name)],
          }}
        />
      </TooltipHintProvider>
    </div>
  );
};
