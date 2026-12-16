import { Chip, Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import { lazy, Suspense } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { MisconfigurationTarget } from '../../finding-detail/misconfiguration-reading-utils';
import type { CheckScenario, UniqueMisconfigurationFinding } from '../unique-misconfiguration-finding-utils';
import { SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useReaderTimeZone } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { formatDate, formatDollar } from '../../../utils';
import { checkFindingType, isPostedWeakness } from '../../finding-detail/misconfiguration-vocabulary';
import { ConfigurationCheckCard, DossierCardFooter, DossierCardGrid, dossierLinkClassName } from '../../finding-detail/ui/configuration-check-cards';
import { DossierCard } from '../../finding-detail/ui/dossier-card';
import { DossierField } from '../../finding-detail/ui/dossier-field';
import { FindingDescriptionCard } from '../../finding-detail/ui/finding-description-card';
import { capabilityChipLabel } from '../../finding-detail/ui/misconfiguration-overview';
import { monthlyTestSeries, scenariosOfLevers } from '../unique-misconfiguration-finding-utils';

const LazyMonthlyTestsChart = lazy(() => import('./monthly-tests-chart').then((m) => ({ default: m.MonthlyTestsChart })));

const CountsAgainstCard: FunctionComponent<{ tenantId: string, targets: Array<MisconfigurationTarget> | undefined }> = ({ tenantId, targets }) => {
  const label = t`What it counts against`;
  if (targets === undefined) {
    return <DossierCard label={label} className="h-full">{null}</DossierCard>;
  }
  const [target, ...others] = targets;
  if (target === undefined) {
    return (
      <DossierCard label={label} className="h-full">
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>Nothing: no measurement rule counts this check against a control, so it changes no risk figure.</Trans>
        </Text>
        <DossierCardFooter>
          <Link to="/$tenantId/{-$organizationId}/settings/engine/measurement-rules" params={{ tenantId }} className={dossierLinkClassName}>
            <Trans>See the mapping rules</Trans>
          </Link>
        </DossierCardFooter>
      </DossierCard>
    );
  }
  const isLayer = target.control !== null;
  const effect = target.measured
    ? <Chip severity="critical" label={isLayer ? t`Fails the layer` : t`Fails the control`} />
    : <Chip severity="medium" label={t`Lowers its tested efficacy`} />;
  return (
    <DossierCard label={label} className="h-full">
      <DossierCardGrid>
        <DossierField label={t`Control`}><Chip label={capabilityChipLabel(target.control ?? target.capability)} /></DossierField>
        {isLayer && <DossierField label={t`Layer`}><Chip label={capabilityChipLabel(target.capability)} /></DossierField>}
        <DossierField label={t`On the applicable assets`}>{effect}</DossierField>
        {others.length > 0 && (
          <DossierField label={t`Also counts against`} className="col-span-2">
            {others.map((other) => <Chip key={other.capability.id} label={capabilityChipLabel(other.capability)} />)}
          </DossierField>
        )}
      </DossierCardGrid>
      <DossierCardFooter>
        <Link to="/$tenantId/{-$organizationId}/controls/$controlId" params={{ tenantId, controlId: target.capability.id }} className={dossierLinkClassName}>
          {isLayer ? <Trans>See the layer</Trans> : <Trans>See the control</Trans>}
        </Link>
      </DossierCardFooter>
    </DossierCard>
  );
};

const scenarioColumns = (): Array<ColumnDefWithOptionsHeader<CheckScenario, unknown>> => [
  {
    id: 'name',
    accessorFn: (row) => row.name,
    header: t`Risk scenario`,
    size: 400,
    cell: ({ row }): ReactElement => {
      const { id, name, organizationId } = row.original;
      return (
        <Link
          to="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId"
          params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', organizationId, riskScenarioId: id })}
          className="text-filigran-brand-primary hover:underline focus-visible:underline"
        >
          {name}
        </Link>
      );
    },
  },
  {
    id: 'ale',
    accessorFn: (row) => row.aleMean,
    header: t`Annual Loss Exposure`,
    size: 170,
    cell: ({ row }): ReactElement => (row.original.aleMean === null ? <EmptyValue /> : <span>{formatDollar(row.original.aleMean)}</span>),
  },
];

/** The scenarios whose data the check's assets carry, by their loss: a check's page prices no fix of its own. */
const ScenariosCard: FunctionComponent<{ finding: UniqueMisconfigurationFinding, organizationId: string | null }> = ({ finding, organizationId }) => {
  const trpc = useTRPC();
  const { data, isLoading, isError } = useQuery(trpc.crqIndicators.getMisconfigurationFixLevers.queryOptions(
    // Only a measured control's check has a lever to read scenarios from: an OpenAEV weakness measures none.
    finding.check === 'tls-pqc' ? { checkName: finding.check, kind: finding.kind, organizationId } : skipToken,
  ));
  const scenarios = data === undefined ? [] : scenariosOfLevers(data);
  return (
    <SectionCard title={t`Risk scenarios`}>
      {isLoading ? (
        <SkeletonGroup label={t`Loading`} loading className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
        </SkeletonGroup>
      ) : isError ? (
        <Text variant="content-compact" className="text-default-secondary"><Trans>Could not load the risk scenarios.</Trans></Text>
      ) : scenarios.length === 0 ? (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>None of the assets this check applies to carries the data of a risk scenario.</Trans>
        </Text>
      ) : (
        <DataPageLayout data={scenarios} columns={scenarioColumns()} storageKey="unique-misconfiguration-scenarios" initialPageSize={10} enableSorting={false} hideToolbar />
      )}
    </SectionCard>
  );
};

const MonthlyTestsCard: FunctionComponent<{ finding: UniqueMisconfigurationFinding, organizationId: string | null }> = ({ finding, organizationId }) => {
  const trpc = useTRPC();
  const { timeZone, queryOptions, fallBackOn } = useReaderTimeZone();
  const { data, error } = useQuery(trpc.findingScore.getUniqueMisconfigurationMonthlyTests.queryOptions(
    { check: finding.check, kind: finding.kind, detail: finding.detail, organizationId, timeZone },
    queryOptions,
  ));
  fallBackOn(error);
  return (
    <DossierCard label={t`Assets tested over 12 months`}>
      {data === undefined ? null : (
        <Suspense fallback={null}>
          <LazyMonthlyTestsChart months={monthlyTestSeries(data, new Date())} type={checkFindingType(finding.check, finding.kind)} />
        </Suspense>
      )}
    </DossierCard>
  );
};

interface UniqueMisconfigurationOverviewProps {
  tenantId: string,
  organizationId: string | null,
  finding: UniqueMisconfigurationFinding,
}

export const UniqueMisconfigurationOverview: FunctionComponent<UniqueMisconfigurationOverviewProps> = ({ tenantId, organizationId, finding }) => {
  const trpc = useTRPC();
  const { data: targets } = useQuery(trpc.measurementRules.getMisconfigurationTargets.queryOptions({ check: finding.check, kind: finding.kind, detail: finding.detail }));
  const posted = isPostedWeakness(finding.check);

  return (
    <div className="flex flex-col gap-5">
      {finding.descriptions.length > 0 && <FindingDescriptionCard description={null} descriptions={finding.descriptions} />}
      <ScenariosCard finding={finding} organizationId={organizationId} />
      <div className="grid items-stretch gap-5 [grid-template-columns:repeat(auto-fit,minmax(30rem,1fr))]">
        <ConfigurationCheckCard check={finding.check} kind={finding.kind} detail={finding.detail} linkToUnique={false}>
          <DossierField label={t`First seen`}>{finding.firstSeenAt === null ? <EmptyValue /> : <span>{formatDate(finding.firstSeenAt)}</span>}</DossierField>
          <DossierField label={posted ? t`Last reported` : t`Last check`}>{finding.lastSeenAt === null ? <EmptyValue /> : <span>{formatDate(finding.lastSeenAt)}</span>}</DossierField>
        </ConfigurationCheckCard>
        <CountsAgainstCard tenantId={tenantId} targets={targets} />
      </div>
      {!posted && <MonthlyTestsCard finding={finding} organizationId={organizationId} />}
    </div>
  );
};
