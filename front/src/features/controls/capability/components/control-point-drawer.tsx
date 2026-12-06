import { Button, Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { ControlPoint, ControlPointRuns } from '../utils/control-points-utils';
import { AssetName } from '../../../../components/shared/asset-name';
import { CardField, DisplayDrawer, DrawerBodyLoading } from '../../../../components/shared';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { useTRPC } from '../../../../lib';
import { assetNameText, checkVerdictTestLink, formatDateMinute, openaevLink } from '../../../../utils';
import { misconfigurationLabel } from '../../../finding-detail/misconfiguration-vocabulary';
import { ExternalLink, MisconfigurationCount } from '../../../supporting-assets/components/check-verdict-source';
import { CHECK_VERDICT_SEVERITY, checkVerdictLabel, RunResult } from '../ui/run-result';
import { useOpenaevConnector } from '../hooks/use-capability-validation';
import { controlPointOriginLabel } from '../ui/control-point-origin';

type Run = ControlPointRuns['runs'][number] & { id: string };
type RunAsset = ControlPointRuns['lastRunAssets'][number] & { id: string };

const Block: FunctionComponent<{ title: string, children: ReactNode }> = ({ title, children }) => (
  <section className="flex flex-col gap-2">
    <Text as="h3" variant="title-xs">{title}</Text>
    {children}
  </section>
);

const RunsTable: FunctionComponent<{ runs: ControlPointRuns['runs'], openaevUrl: string | null, openaevTenantId: string }> = ({ runs, openaevUrl, openaevTenantId }) => {
  const columns: Array<ColumnDefWithOptionsHeader<Run, unknown>> = [
    {
      id: 'ranAt',
      header: t`Date`,
      size: 200,
      cell: ({ row }): ReactElement => {
        const label = formatDateMinute(row.original.ranAt);
        const href = openaevLink(openaevUrl, openaevTenantId, { kind: 'simulation', simulationId: row.original.simulationId });
        return href === null ? <span>{label}</span> : <ExternalLink href={href} label={t`Open the simulation of ${label} in OpenAEV`}>{label}</ExternalLink>;
      },
    },
    { id: 'assets', header: t`Assets`, size: 90, cell: ({ row }): ReactElement => <span className="tabular-nums">{row.original.assets}</span> },
    { id: 'result', header: t`Result`, size: 240, cell: ({ row }): ReactElement => <RunResult result={row.original} /> },
  ];
  return (
    <DataPageLayout
      data={runs.map((run) => ({ ...run, id: run.simulationId }))}
      columns={columns}
      storageKey="control-point-runs"
      enableSorting={false}
      hideToolbar
      fixedColumnWidths
      emptyState={<Text variant="content-compact" className="text-default-secondary"><Trans>No simulation of this scenario has run a check yet.</Trans></Text>}
    />
  );
};

const LastRunAssetsTable: FunctionComponent<{ assets: ControlPointRuns['lastRunAssets'], openaevUrl: string | null }> = ({ assets, openaevUrl }) => {
  const columns: Array<ColumnDefWithOptionsHeader<RunAsset, unknown>> = [
    {
      id: 'asset',
      header: t`Supporting asset`,
      size: 220,
      cell: ({ row }): ReactElement => <AssetName name={row.original.name} derivedName={row.original.derivedName} className="block min-w-0 truncate" />,
    },
    {
      id: 'verdict',
      header: t`Verdict`,
      size: 110,
      cell: ({ row }): ReactElement => <Chip severity={CHECK_VERDICT_SEVERITY[row.original.verdict]} label={checkVerdictLabel(row.original.verdict)} />,
    },
    {
      id: 'misconfigurations',
      header: t`Misconfigurations`,
      size: 140,
      cell: ({ row }): ReactElement => (
        <MisconfigurationCount labels={row.original.misconfigurationKinds?.map((kind) => misconfigurationLabel(kind, null)) ?? null} />
      ),
    },
    {
      id: 'openaev',
      header: '',
      size: 56,
      cell: ({ row }): ReactElement | null => {
        const href = checkVerdictTestLink(openaevUrl, row.original);
        const name = assetNameText(row.original, t`Unnamed asset`);
        return href === null ? null : <ExternalLink href={href} label={t`Open the test of ${name} in OpenAEV`}>{null}</ExternalLink>;
      },
    },
  ];
  return (
    <DataPageLayout
      data={assets.map((asset) => ({ ...asset, id: asset.supportingAssetId }))}
      columns={columns}
      storageKey="control-point-last-run-assets"
      enableSorting={false}
      hideToolbar
      fixedColumnWidths
      emptyState={<Text variant="content-compact" className="text-default-secondary"><Trans>The last run reached no asset OpenCRQ knows.</Trans></Text>}
    />
  );
};

/**
 * One control point, read-only: how it came to measure the control, its schedule, its runs and its
 * last run asset by asset. A rerun is OpenAEV's to launch, so it opens the scenario there.
 */
export const ControlPointDrawer: FunctionComponent<{ point: ControlPoint, onClose: () => void }> = ({ point, onClose }) => {
  const trpc = useTRPC();
  const { url: openaevUrl } = useOpenaevConnector();
  const { data, isPending, isError } = useQuery(trpc.controlCapabilities.getControlPointRuns.queryOptions({ controlPointId: point.id }));
  const scenarioHref = openaevLink(openaevUrl, point.openaevTenantId, { kind: 'scenario', scenarioId: point.openaevScenarioId });
  const lastRunAt = point.lastRunAt ?? data?.runs.at(0)?.ranAt ?? null;

  return (
    <DisplayDrawer open onClose={onClose} size="lg" title={point.name} overline={t`OpenAEV control point`}>
      {isPending ? <DrawerBodyLoading /> : (
        <div className="flex flex-col gap-6">
          {point.goneAt !== null && (
            <Text variant="content-compact" role="note" className="text-default-secondary">
              {t`OpenAEV no longer has this scenario: its verdicts keep counting until they expire.`}
            </Text>
          )}
          {scenarioHref !== null && point.goneAt === null && (
            <div className="flex flex-wrap gap-2">
              <Button priority="secondary" asChild>
                <a href={scenarioHref} target="_blank" rel="noopener noreferrer">
                  {t`Open in OpenAEV`}
                  <Icon name="external-link" size={16} />
                </a>
              </Button>
              <Button asChild>
                <a href={scenarioHref} target="_blank" rel="noopener noreferrer">
                  {t`Rerun in OpenAEV`}
                  <Icon name="external-link" size={16} />
                </a>
              </Button>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <CardField title={t`Measures`}><Text as="p" variant="content-base-medium">{point.capability.name}</Text></CardField>
            <CardField title={t`Origin`}><Text as="p" variant="content-base-medium">{controlPointOriginLabel(point)}</Text></CardField>
            <CardField title={t`Injectors`}>
              <Text as="p" variant="content-base-medium">{point.injectorTypes.length === 0 ? <EmptyValue /> : point.injectorTypes.join(', ')}</Text>
            </CardField>
            <CardField title={t`Recurrence`}>
              <Text as="p" variant="content-base-medium" className="font-mono">{point.recurrence ?? t`None`}</Text>
            </CardField>
            <CardField title={t`Last run`}>
              <Text as="p" variant="content-base-medium">{lastRunAt === null ? <EmptyValue /> : formatDateMinute(lastRunAt)}</Text>
            </CardField>
            <CardField title={t`Next run`}>
              <Text as="p" variant="content-base-medium">{point.nextRunAt === null ? <EmptyValue /> : formatDateMinute(point.nextRunAt)}</Text>
            </CardField>
          </div>
          {isError || data === undefined
            ? (
              <Text variant="content-compact" role="alert" className="text-default-secondary">
                <Trans>The runs of this control point could not be read. Close the drawer and open it again to try again.</Trans>
              </Text>
            )
            : (
              <>
                <Block title={t`Runs`}>
                  <RunsTable runs={data.runs} openaevUrl={openaevUrl} openaevTenantId={point.openaevTenantId} />
                </Block>
                <Block title={t`Last run, asset by asset`}>
                  <LastRunAssetsTable assets={data.lastRunAssets} openaevUrl={openaevUrl} />
                </Block>
              </>
            )}
        </div>
      )}
    </DisplayDrawer>
  );
};
