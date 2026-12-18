import { Chip, Icon, Text } from '@filigran/design-system';
import type { ChipSeverity } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { AttackControl, AttackFindingReading, AttackTest } from '../attack-reading-utils';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate, getExpectationTypeLabel } from '../../../utils';
import { countedControlOf } from '../attack-reading-utils';
import { attackEffectLabel, attackResultLabel, estateReadingLabel } from '../attack-vocabulary';
import { testLinkOf } from '../misconfiguration-reading-utils';
import { DossierCard } from './dossier-card';
import { EstateReadingLabel } from './estate-reading-hint';
import { DossierField } from './dossier-field';

const COLUMN_SIZES = { current: 132, function: 200, here: 180, estate: 180, platform: 200 };

const linkClassName = 'inline-flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline';

const CardFooterLink: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <div className="mt-auto border-t pt-4" style={{ borderColor: 'var(--border-elevation-subtle-soft)' }}>{children}</div>
);

const RESULT_SEVERITY: Record<'held' | 'got_through', ChipSeverity> = { held: 'low', got_through: 'critical' };

const EFFECT_SEVERITY: Partial<Record<AttackControl['effect'], ChipSeverity>> = { lowers: 'critical', upholds: 'low' };

/** A table row is keyed by `id`. */
type AttackRow = AttackTest & { id: string };

const attackColumns = (tenantId: string): Array<ColumnDefWithOptionsHeader<AttackRow, unknown>> => [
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
    id: 'function',
    accessorFn: (row) => row.expectationType,
    header: t`Function`,
    size: COLUMN_SIZES.function,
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
      const label = attackResultLabel(expectationType, result?.verdict ?? null);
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
    header: t`Control tested`,
    size: COLUMN_SIZES.platform,
    cell: ({ row }): ReactElement => (row.original.securityPlatformType
      ? <Chip label={row.original.securityPlatformType} />
      : <EmptyValue />),
  },
];

interface AttackTestsCardProps {
  tenantId: string,
  attacks: Array<AttackTest>,
  testName: string | null,
  lastRun: Date | string | null,
  testLink: string | null,
}

const AttackTestsCard: FunctionComponent<AttackTestsCardProps> = ({ tenantId, attacks, testName, lastRun, testLink }) => (
  <DossierCard label={t`The test's attacks`}>
    {(testName !== null || lastRun !== null) && (
      <div className="flex flex-wrap items-center gap-2">
        {testName !== null && <Chip label={testName} />}
        {lastRun !== null && <Chip label={formatDate(lastRun)} />}
      </div>
    )}
    <DataPageLayout
      data={attacks.map((attack) => ({ ...attack, id: attack.evidenceId }))}
      columns={attackColumns(tenantId)}
      storageKey="attack-finding-attacks"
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

const controlChipLabel = (control: Pick<AttackControl, 'externalId' | 'name'>): string => `${control.externalId} ${control.name}`;

const CountsAgainstCard: FunctionComponent<{
  tenantId: string,
  securityPlatformType: string | null,
  controls: AttackFindingReading['controls'],
}> = ({ tenantId, securityPlatformType, controls }) => {
  const label = t`What it counts against`;
  const counted = countedControlOf(controls);
  const shown = counted ?? controls.at(0);
  if (shown === undefined) {
    return (
      <DossierCard label={label} className="h-full">
        <Text variant="content-compact" className="text-default-secondary">
          {securityPlatformType
            ? <Trans>Nothing: the control {securityPlatformType} does not count this result, so it changes no risk figure.</Trans>
            : <Trans>Nothing: the test named no control, so its result counts nowhere until a rule files it.</Trans>}
        </Text>
      </DossierCard>
    );
  }
  const others = controls.filter((control) => control.capabilityId !== shown.capabilityId);
  return (
    <DossierCard label={label} className="h-full">
      <div className="grid grid-cols-2 gap-x-6 gap-y-4">
        <DossierField label={t`Control`} className="col-span-2"><Chip label={controlChipLabel(shown)} /></DossierField>
        {securityPlatformType && <DossierField label={t`Control tested`}><Chip label={securityPlatformType} /></DossierField>}
        <DossierField label={t`On this asset`}>
          <Chip severity={EFFECT_SEVERITY[shown.effect]} label={attackEffectLabel(shown.effect)} />
        </DossierField>
        {others.length > 0 && (
          <DossierField label={t`Also read into`} className="col-span-2">
            {others.map((other) => <Chip key={other.capabilityId} label={controlChipLabel(other)} />)}
          </DossierField>
        )}
      </div>
      {counted === null && (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No control this test counts for covers this technique for this function, so the result changes no risk figure.</Trans>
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

interface AttackOverviewProps {
  evidenceId: string,
  tenantId: string,
  organizationId: string | null,
}

export const AttackOverview: FunctionComponent<AttackOverviewProps> = ({ evidenceId, tenantId, organizationId }) => {
  const trpc = useTRPC();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: reading } = useQuery(trpc.controlValidation.getAttackFindingReading.queryOptions({ evidenceId, organizationId }));

  if (!finding || !reading) {
    return null;
  }
  const testLink = testLinkOf(finding.sources);

  return (
    <div className="flex flex-col gap-5">
      <AttackTestsCard
        tenantId={tenantId}
        attacks={reading.attacks}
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
