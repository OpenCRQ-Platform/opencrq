import { Chip, Text } from '@filigran/design-system';
import type { ChipSeverity } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ExpectationType } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { EstateExpectation, UniqueTechniqueControl, UniqueTechniqueFindingReading } from '../unique-technique-reading-utils';
import { TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDate, getEndpointPlatformLabel, getExpectationTypeLabel } from '../../../utils';
import { DossierCard, DossierField } from '../../finding-detail';
import { EstateReadingLabel } from '../../finding-detail/ui/estate-reading-hint';
import { countedControlOf } from '../../finding-detail/expectation-reading-utils';
import { estateReadingLabel, expectationEffectLabel, missingAssetsLabel } from '../../finding-detail/expectation-vocabulary';
import { MitreDescription } from '../../mitre-attack/components/mitre-description';

const COLUMN_SIZES = { current: 132, expectation: 180, estate: 180, missing: 180, platform: 200, lastTest: 160 };

const linkClassName = 'inline-flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline';

const EFFECT_SEVERITY: Partial<Record<UniqueTechniqueControl['effect'], ChipSeverity>> = { lowers: 'critical', upholds: 'low' };

const CardFooterLink: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <div className="mt-auto border-t pt-4" style={{ borderColor: 'var(--border-elevation-subtle-soft)' }}>{children}</div>
);

interface UniqueTechnique {
  externalId: string,
  expectationType: ExpectationType,
  description: string | null,
  tactics: Array<{ externalId: string, name: string }>,
  platforms: Array<string>,
  firstSeenAt: Date | string | null,
  lastSeenAt: Date | string | null,
}

const WhatItIsCard: FunctionComponent<{ finding: UniqueTechnique }> = ({ finding }) => (
  <DossierCard label={t`What it is`} className="h-full">
    <div className="grid grid-cols-2 gap-x-6 gap-y-4">
      <DossierField label={t`Expectation`}><Chip label={getExpectationTypeLabel(finding.expectationType)} /></DossierField>
      <DossierField label={t`Tactics`}>
        {finding.tactics.length === 0 ? <EmptyValue /> : finding.tactics.map((tactic) => <Chip key={tactic.externalId} label={tactic.name} />)}
      </DossierField>
      <DossierField label={t`Platforms`} className="col-span-2">
        {finding.platforms.length === 0
          ? <EmptyValue />
          : finding.platforms.map((platform) => <Chip key={platform} label={getEndpointPlatformLabel(platform)} />)}
      </DossierField>
      <DossierField label={t`First seen`}>
        {finding.firstSeenAt === null ? <EmptyValue /> : <Chip label={formatDate(finding.firstSeenAt)} />}
      </DossierField>
      <DossierField label={t`Last seen`}>
        {finding.lastSeenAt === null ? <EmptyValue /> : <Chip label={formatDate(finding.lastSeenAt)} />}
      </DossierField>
    </div>
    <CardFooterLink>
      <Link
        to="/$tenantId/{-$organizationId}/settings/taxonomies/mitre-attack/techniques/$techniqueExternalId"
        params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', techniqueExternalId: finding.externalId })}
        className={linkClassName}
      >
        <Trans>See the technique</Trans>
      </Link>
    </CardFooterLink>
  </DossierCard>
);

const controlChipLabel = (control: Pick<UniqueTechniqueControl, 'externalId' | 'name'>): string => `${control.externalId} ${control.name}`;

const CountsAgainstCard: FunctionComponent<{ tenantId: string, controls: Array<UniqueTechniqueControl> }> = ({ tenantId, controls }) => {
  const label = t`What it counts against`;
  const counted = countedControlOf(controls);
  const shown = counted ?? controls.at(0);
  if (shown === undefined) {
    return (
      <DossierCard label={label} className="h-full">
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>Nothing: the security platforms of the affected assets are read into no control, so these results change no risk figure.</Trans>
        </Text>
      </DossierCard>
    );
  }
  const others = controls.filter((control) => control.capabilityId !== shown.capabilityId);
  return (
    <DossierCard label={label} className="h-full">
      <div className="grid grid-cols-2 gap-x-6 gap-y-4">
        <DossierField label={t`Control`} className="col-span-2"><Chip label={controlChipLabel(shown)} /></DossierField>
        <DossierField label={plural(shown.securityPlatformTypes.length, { one: 'Through its platform', other: 'Through its platforms' })}>
          {shown.securityPlatformTypes.map((platform) => <Chip key={platform} label={platform} />)}
        </DossierField>
        <DossierField label={t`On the affected assets`}>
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
          <Trans>No control these platforms are read into covers this technique for this expectation, so these results change no risk figure.</Trans>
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

/** A table row is keyed by `id`. */
type ExpectationRow = EstateExpectation & { id: string };

/** One platform as itself; several as their count, named on hover, so the cell keeps one value. */
const PlatformCell: FunctionComponent<{ platforms: Array<string> }> = ({ platforms }) => {
  const [only] = platforms;
  if (only === undefined) {
    return <EmptyValue />;
  }
  if (platforms.length === 1) {
    return <Chip label={only} />;
  }
  return (
    <TooltipHintProvider>
      <TooltipHint hint={platforms.join(', ')}>
        <span><Chip label={plural(platforms.length, { one: '# platform', other: '# platforms' })} /></span>
      </TooltipHint>
    </TooltipHintProvider>
  );
};

const expectationColumns = (externalId: string): Array<ColumnDefWithOptionsHeader<ExpectationRow, unknown>> => [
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
      const { expectationType, current, missingAssetCount } = row.original;
      const label = getExpectationTypeLabel(expectationType);
      return current || missingAssetCount === 0
        ? <span>{label}</span>
        : (
          <Link
            to="/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType/overview"
            params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', externalId, expectationType })}
            className="text-filigran-brand-primary hover:underline focus-visible:underline"
          >
            {label}
          </Link>
        );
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
    id: 'missing',
    accessorFn: (row) => row.missingAssetCount,
    header: t`Assets that failed it`,
    size: COLUMN_SIZES.missing,
    cell: ({ row }): ReactElement => (row.original.missingAssetCount === 0
      ? <EmptyValue />
      : <Chip severity="critical" label={missingAssetsLabel(row.original.expectationType, row.original.missingAssetCount)} />),
  },
  {
    id: 'platform',
    accessorFn: (row) => row.securityPlatformTypes.join(','),
    header: t`Security platform`,
    size: COLUMN_SIZES.platform,
    cell: ({ row }): ReactElement => <PlatformCell platforms={row.original.securityPlatformTypes} />,
  },
  {
    id: 'lastTest',
    accessorFn: (row) => row.lastTestAt,
    header: t`Last test`,
    size: COLUMN_SIZES.lastTest,
    cell: ({ row }): ReactElement => (row.original.lastTestAt === null
      ? <EmptyValue />
      : <span className="text-default-secondary">{formatDate(row.original.lastTestAt)}</span>),
  },
];

interface UniqueTechniqueOverviewProps {
  tenantId: string,
  finding: UniqueTechnique,
  reading: UniqueTechniqueFindingReading,
}

export const UniqueTechniqueOverview: FunctionComponent<UniqueTechniqueOverviewProps> = ({ tenantId, finding, reading }) => (
  <div className="flex flex-col gap-5">
    <div className="grid items-stretch gap-5 lg:grid-cols-2">
      <WhatItIsCard finding={finding} />
      <CountsAgainstCard tenantId={tenantId} controls={reading.controls} />
    </div>
    <DossierCard label={t`Expectations across the estate`}>
      <DataPageLayout
        data={reading.expectations.map((expectation) => ({ ...expectation, id: expectation.expectationType }))}
        columns={expectationColumns(finding.externalId)}
        storageKey="unique-technique-finding-expectations"
        enableSorting={false}
        hideToolbar
        hidePagination
      />
    </DossierCard>
    <DossierCard label={t`Description`}>
      {finding.description
        ? <MitreDescription text={finding.description} />
        : <Text variant="content-compact" className="text-default-secondary"><Trans>No description in the catalogue.</Trans></Text>}
    </DossierCard>
  </div>
);
