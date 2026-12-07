import { Chip, Icon, Text } from '@filigran/design-system';
import type { ChipSeverity } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ExpectationControl, ExpectationFindingReading, TestExpectation } from '../expectation-reading-utils';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate, getExpectationTypeLabel } from '../../../utils';
import { buildLinks } from '../../supporting-assets/connectors-utils';
import { countedControlOf } from '../expectation-reading-utils';
import { estateReadingLabel, expectationEffectLabel, expectationResultLabel } from '../expectation-vocabulary';
import { testLinkOf } from '../misconfiguration-reading-utils';
import { DossierCard } from './dossier-card';
import { EstateReadingLabel } from './estate-reading-hint';
import { DossierField } from './dossier-field';

const COLUMN_SIZES = { current: 132, expectation: 200, here: 180, estate: 180, platform: 200 };

const linkClassName = 'inline-flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline';

const CardFooterLink: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <div className="mt-auto border-t pt-4" style={{ borderColor: 'var(--border-elevation-subtle-soft)' }}>{children}</div>
);

const RESULT_SEVERITY: Record<'held' | 'got_through', ChipSeverity> = { held: 'low', got_through: 'critical' };

const EFFECT_SEVERITY: Partial<Record<ExpectationControl['effect'], ChipSeverity>> = { lowers: 'critical', upholds: 'low' };

/** A table row is keyed by `id`. */
type ExpectationRow = TestExpectation & { id: string };

const expectationColumns = (tenantId: string): Array<ColumnDefWithOptionsHeader<ExpectationRow, unknown>> => [
  {
    id: 'current',
    header: () => <span className="sr-only">{t`This finding`}</span>,
    optionsHeader: () => null,
    size: COLUMN_SIZES.current,
    enableHiding: false,
    enableResizing: false,
    cell: ({ row }): ReactElement | null => (row.original.current ? <Chip label={t`This finding`} /> : null),
  },
  {
    id: 'expectation',
    accessorFn: (row) => row.expectationType,
    header: t`Expectation`,
    size: COLUMN_SIZES.expectation,
    cell: ({ row }): ReactElement => {
      const { evidenceId, expectationType, current } = row.original;
      const label = getExpectationTypeLabel(expectationType);
      return current
        ? <span>{label}</span>
        : (
          <Link
            to="/$tenantId/{-$organizationId}/findings/$evidenceId/overview"
            params={(prev) => ({ ...prev, tenantId, evidenceId })}
            className="text-filigran-brand-primary hover:underline focus-visible:underline"
          >
            {label}
          </Link>
        );
    },
  },
  {
    id: 'here',
    accessorFn: (row) => row.result?.verdict ?? null,
    header: t`On this asset`,
    size: COLUMN_SIZES.here,
    cell: ({ row }): ReactElement => {
      const { expectationType, result } = row.original;
      const label = expectationResultLabel(expectationType, result?.verdict ?? null);
      return result === null
        ? <span className="text-default-secondary">{label}</span>
        : <Chip severity={RESULT_SEVERITY[result.verdict]} label={label} />;
    },
  },
  {
    id: 'estate',
    accessorFn: (row) => row.estate?.total ?? null,
    header: () => <EstateReadingLabel label={t`Across the estate`} />,
    optionsHeader: () => t`Across the estate`,
    size: COLUMN_SIZES.estate,
    cell: ({ row }): ReactElement => (
      <span className={row.original.estate === null ? 'text-default-secondary' : 'tabular-nums'}>
        {estateReadingLabel(row.original.expectationType, row.original.estate)}
      </span>
    ),
  },
  {
    id: 'platform',
    accessorFn: (row) => row.securityPlatformType,
    header: t`Security platform`,
    size: COLUMN_SIZES.platform,
    cell: ({ row }): ReactElement => (row.original.securityPlatformType === null
      ? <EmptyValue />
      : <Chip label={row.original.securityPlatformType} />),
  },
];

interface TestExpectationsCardProps {
  tenantId: string,
  expectations: Array<TestExpectation>,
  testName: string | null,
  lastRun: Date | string | null,
  testLink: string | null,
}

const TestExpectationsCard: FunctionComponent<TestExpectationsCardProps> = ({ tenantId, expectations, testName, lastRun, testLink }) => (
  <DossierCard label={t`The test's expectations`}>
    {(testName !== null || lastRun !== null) && (
      <div className="flex flex-wrap items-center gap-2">
        {testName !== null && <Chip label={testName} />}
        {lastRun !== null && <Chip label={formatDate(lastRun)} />}
      </div>
    )}
    <DataPageLayout
      data={expectations.map((expectation) => ({ ...expectation, id: expectation.evidenceId }))}
      columns={expectationColumns(tenantId)}
      storageKey="expectation-finding-expectations"
      enableSorting={false}
      hideToolbar
      hidePagination
    />
    <CardFooterLink>
      {testLink === null
        ? <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Test in OpenAEV, link unavailable</Trans></Text>
        : (
          <a href={testLink} target="_blank" rel="noopener noreferrer" className={linkClassName}>
            <Trans>Open the test in OpenAEV</Trans>
            <Icon name="external-link" size={16} />
          </a>
        )}
    </CardFooterLink>
  </DossierCard>
);

const controlChipLabel = (control: Pick<ExpectationControl, 'externalId' | 'name'>): string => `${control.externalId} ${control.name}`;

const CountsAgainstCard: FunctionComponent<{
  tenantId: string,
  securityPlatformType: string | null,
  controls: ExpectationFindingReading['controls'],
}> = ({ tenantId, securityPlatformType, controls }) => {
  const label = t`What it counts against`;
  const counted = countedControlOf(controls);
  const shown = counted ?? controls.at(0);
  if (securityPlatformType === null || shown === undefined) {
    return (
      <DossierCard label={label} className="h-full">
        <Text variant="content-compact" className="text-default-secondary">
          {securityPlatformType === null
            ? <Trans>Nothing: the test named no security platform, so its result is read into no control and changes no risk figure.</Trans>
            : <Trans>Nothing: the security platform {securityPlatformType} is read into no control, so this result changes no risk figure.</Trans>}
        </Text>
      </DossierCard>
    );
  }
  const others = controls.filter((control) => control.capabilityId !== shown.capabilityId);
  return (
    <DossierCard label={label} className="h-full">
      <div className="grid grid-cols-2 gap-x-6 gap-y-4">
        <DossierField label={t`Control`} className="col-span-2"><Chip label={controlChipLabel(shown)} /></DossierField>
        <DossierField label={t`Through its platform`}><Chip label={securityPlatformType} /></DossierField>
        <DossierField label={t`On this asset`}>
          <Chip severity={EFFECT_SEVERITY[shown.effect]} label={expectationEffectLabel(shown.effect)} />
        </DossierField>
        {others.length > 0 && (
          <DossierField label={t`Also read into`} className="col-span-2">
            {others.map((other) => <Chip key={other.capabilityId} label={controlChipLabel(other)} />)}
          </DossierField>
        )}
      </div>
      {counted === null && (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No control this platform is read into covers this technique for this expectation, so the result changes no risk figure.</Trans>
        </Text>
      )}
      <CardFooterLink>
        <Link to="/$tenantId/{-$organizationId}/controls/$controlId" params={{ tenantId, controlId: shown.capabilityId }} className={linkClassName}>
          <Trans>See the control</Trans>
        </Link>
      </CardFooterLink>
    </DossierCard>
  );
};

interface ExpectationOverviewProps {
  evidenceId: string,
  tenantId: string,
  organizationId: string | null,
}

export const ExpectationOverview: FunctionComponent<ExpectationOverviewProps> = ({ evidenceId, tenantId, organizationId }) => {
  const trpc = useTRPC();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());
  const { data: reading } = useQuery(trpc.controlValidation.getExpectationFindingReading.queryOptions({ evidenceId, organizationId }));

  if (!finding || !reading) {
    return null;
  }
  // Sources come back oldest-first, so the one shown does not change between two identical requests.
  const primarySource = finding.sources.at(0) ?? null;
  const testLink = testLinkOf(buildLinks({
    connectorSource: primarySource?.source ?? null,
    sourceScenarioId: finding.sourceScenarioId,
    sourceSimulationId: finding.sourceSimulationId,
    sourceInjectId: finding.sourceInjectId,
    sourceFindingId: primarySource?.sourceFindingId ?? null,
    externalReference: primarySource?.externalReference ?? null,
    openaevUrl: connectorsStatus?.openaev.url ?? null,
    openaevTenantId: primarySource?.openaevTenantId ?? null,
  }));

  return (
    <div className="flex flex-col gap-5">
      <TestExpectationsCard
        tenantId={tenantId}
        expectations={reading.expectations}
        testName={finding.sourceScenarioName}
        // The latest of every test the finding's sources sent, which the sync advances on each of them.
        lastRun={finding.evaluatedAt}
        testLink={testLink}
      />
      <div className="grid items-stretch gap-5 [grid-template-columns:repeat(auto-fill,minmax(30rem,1fr))]">
        <CountsAgainstCard tenantId={tenantId} securityPlatformType={finding.securityPlatformType} controls={reading.controls} />
      </div>
    </div>
  );
};
