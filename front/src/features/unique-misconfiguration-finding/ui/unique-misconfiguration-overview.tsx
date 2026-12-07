import { Chip, Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { MisconfigurationTarget } from '../../finding-detail/misconfiguration-reading-utils';
import type { MisconfigurationFixLeverRow, UniqueMisconfigurationFinding } from '../unique-misconfiguration-finding-utils';
import { InfoTooltip, SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate, formatDollar } from '../../../utils';
import { DossierCard } from '../../finding-detail/ui/dossier-card';
import { DossierField } from '../../finding-detail/ui/dossier-field';
import { FIX_GAINS_ANCHOR } from '../../finding-detail/ui/misconfiguration-finding-dossier';
import { capabilityChipLabel, DossierCardFooter, DossierCardGrid, dossierLinkClassName } from '../../finding-detail/ui/misconfiguration-overview';
import { MonoChip } from '../../finding-detail/ui/mono-chip';
import { misconfigurationFix } from '../../finding-detail/misconfiguration-vocabulary';
import { FailingFixGainCell } from '../../risk-scenarios/components/failing-fix-gain-cell';
import { failingAssetsOf } from '../unique-misconfiguration-finding-utils';

const WhatItIsCard: FunctionComponent<{ finding: UniqueMisconfigurationFinding }> = ({ finding }) => {
  const fix = misconfigurationFix(finding.kind);
  return (
    <DossierCard label={t`What it is`} className="h-full">
      <DossierCardGrid>
        <DossierField label={t`Test`}><MonoChip>{finding.check}</MonoChip></DossierField>
        <DossierField label={t`Ports`}>
          {finding.ports.length === 0
            ? <EmptyValue />
            : <span className="flex flex-wrap gap-1.5">{finding.ports.map((port) => <MonoChip key={port}>{port}</MonoChip>)}</span>}
        </DossierField>
        <DossierField label={t`First seen`}>{finding.firstSeenAt === null ? <EmptyValue /> : <Chip label={formatDate(finding.firstSeenAt)} />}</DossierField>
        <DossierField label={t`Last test`}>{finding.lastSeenAt === null ? <EmptyValue /> : <Chip label={formatDate(finding.lastSeenAt)} />}</DossierField>
        <DossierField label={t`What fixes it`} className="col-span-2">
          <span className="flex flex-wrap gap-1.5">
            <Chip label={fix.action} />
            {fix.setting !== null && <MonoChip>{fix.setting}</MonoChip>}
          </span>
        </DossierField>
      </DossierCardGrid>
    </DossierCard>
  );
};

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
          <Trans>Nothing: no measurement rule counts this kind of misconfiguration against a control, so it changes no risk figure.</Trans>
        </Text>
        <DossierCardFooter>
          <Link to="/$tenantId/{-$organizationId}/settings/engine/measurement-rules" params={{ tenantId }} className={dossierLinkClassName}>
            <Trans>See the measurement rules</Trans>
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
        {isLayer && <DossierField label={t`Layer`}><Chip label={capabilityChipLabel(target.capability)} /></DossierField>}
        <DossierField label={t`Control`}><Chip label={capabilityChipLabel(target.control ?? target.capability)} /></DossierField>
        <DossierField label={t`Measurement rule`}><Chip label={target.ruleName} /></DossierField>
        <DossierField label={t`On the affected assets`}>{effect}</DossierField>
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

const NO_RULE_LINE = (): string => t`No measurement rule counts this kind of misconfiguration against a control, so fixing it changes no risk figure.`;

const notMeasuredLine = (controlName: string): string =>
  t`This misconfiguration counts against ${controlName}: it lowers that control's tested efficacy in every scenario of its scope, with no lever priced per asset.`;

const LeverCell: FunctionComponent<{ row: MisconfigurationFixLeverRow }> = ({ row }) => {
  const { lever } = row;
  switch (lever.state) {
    case 'no-rule':
      return <Text variant="content-caption" className="text-default-secondary">{NO_RULE_LINE()}</Text>;
    case 'not-measured':
      return <Text variant="content-caption" className="text-default-secondary">{notMeasuredLine(row.controlName ?? '')}</Text>;
    case 'amount':
    case 'zero':
    case 'none-failing':
    case 'no-ale':
    case 'not-computed':
      return <FailingFixGainCell lever={lever} baselineAle={row.aleMean} olderThanHeadline={row.olderThanHeadline} />;
  }
};

const leverColumns = (): Array<ColumnDefWithOptionsHeader<MisconfigurationFixLeverRow, unknown>> => [
  {
    id: 'name',
    accessorFn: (row) => row.name,
    header: t`Risk scenario`,
    size: 300,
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
    id: 'fixedBy',
    accessorFn: (row) => row.thirdParty?.name ?? '',
    header: t`Fixed by`,
    size: 200,
    cell: ({ row }): ReactElement => (row.original.thirdParty === null
      ? <span>{t`You`}</span>
      : <Chip label={row.original.thirdParty.name} />),
  },
  {
    id: 'ale',
    accessorFn: (row) => row.aleMean,
    header: t`Annual Loss Exposure`,
    size: 170,
    cell: ({ row }): ReactElement => (row.original.aleMean === null ? <EmptyValue /> : <span>{formatDollar(row.original.aleMean)}</span>),
  },
  {
    id: 'failing',
    accessorFn: (row) => failingAssetsOf(row),
    header: t`Failing assets`,
    size: 140,
    cell: ({ row }): ReactElement => <span className="tabular-nums">{failingAssetsOf(row.original)}</span>,
  },
  {
    id: 'gain',
    accessorFn: (row) => (row.lever.state === 'amount' ? row.lever.mean : null),
    header: t`Fix gain`,
    size: 260,
    cell: ({ row }): ReactElement => <LeverCell row={row.original} />,
  },
];

const FixLeversInfoTooltip: FunctionComponent = () => (
  <InfoTooltip label={t`How these gains are computed`} side="bottom">
    <span><Trans>This misconfiguration carries no risk of its own: the risk comes from the control a measurement rule counts its kind against.</Trans></span>
    <span><Trans>Each row is the annual loss the scenario would lose if every failing asset of that control passed: your own assets on one row, each third party's endpoints on a row of their own, since they are that third party's to fix.</Trans></span>
  </InfoTooltip>
);

const FixLeversCard: FunctionComponent<{ check: Extract<MisconfigurationCheck, 'tls-pqc'>, kind: MisconfigurationKind, organizationId: string | null }> = ({ check, kind, organizationId }) => {
  const trpc = useTRPC();
  const { data, isLoading, isError } = useQuery(trpc.crqIndicators.getMisconfigurationFixLevers.queryOptions({ checkName: check, kind, organizationId }));
  const thirdPartyRows = (data ?? []).filter((row) => row.thirdParty !== null).length;

  return (
    <SectionCard title={t`What fixing it is worth`} headerAction={<FixLeversInfoTooltip />}>
      {isLoading ? (
        <SkeletonGroup label={t`Loading`} loading className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
        </SkeletonGroup>
      ) : isError || data === undefined ? (
        <Text variant="content-compact" className="text-default-secondary"><Trans>Could not load the risk scenarios.</Trans></Text>
      ) : data.length === 0 ? (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>None of the affected assets carries the data of an encrypted data exfiltration scenario, so fixing them lowers none of their risk. Link them to the primary assets whose data they transmit or store.</Trans>
        </Text>
      ) : (
        <div className="flex flex-col gap-2">
          {thirdPartyRows > 0 && (
            <Text variant="content-compact">
              {plural(thirdPartyRows, {
                one: 'One row is for a third party to fix: ask it to fix every one of its failing endpoints.',
                other: '# rows are for third parties to fix: ask each one to fix every one of its failing endpoints.',
              })}
            </Text>
          )}
          <DataPageLayout
            data={data}
            columns={leverColumns()}
            storageKey="unique-misconfiguration-fix-levers"
            initialPageSize={10}
            enableSorting={false}
            hideToolbar
          />
        </div>
      )}
    </SectionCard>
  );
};

interface UniqueMisconfigurationOverviewProps {
  tenantId: string,
  organizationId: string | null,
  finding: UniqueMisconfigurationFinding,
}

export const UniqueMisconfigurationOverview: FunctionComponent<UniqueMisconfigurationOverviewProps> = ({ tenantId, organizationId, finding }) => {
  const trpc = useTRPC();
  const { data: targets } = useQuery(trpc.measurementRules.getMisconfigurationTargets.queryOptions({ check: finding.check, kind: finding.kind }));

  return (
    <div className="flex flex-col gap-5">
      <div className="grid items-stretch gap-5 [grid-template-columns:repeat(auto-fit,minmax(30rem,1fr))]">
        <WhatItIsCard finding={finding} />
        <CountsAgainstCard tenantId={tenantId} targets={targets} />
      </div>
      {/* Only a measured control's check has a lever to fix: an OpenAEV weakness measures none. */}
      {finding.check === 'tls-pqc' && (
        <div id={FIX_GAINS_ANCHOR} className="scroll-mt-4">
          <FixLeversCard check={finding.check} kind={finding.kind} organizationId={organizationId} />
        </div>
      )}
    </div>
  );
};
