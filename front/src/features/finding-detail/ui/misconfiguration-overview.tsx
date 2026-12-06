import { Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactNode } from 'react';
import type { MisconfigurationTarget } from '../misconfiguration-reading-utils';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { buildLinks } from '../../supporting-assets/connectors-utils';
import { getFindingFirstSeen } from '../../supporting-assets/finding-dates-utils';
import { testLinkOf, testReadingOf } from '../misconfiguration-reading-utils';
import { DossierCard } from './dossier-card';
import { DossierField } from './dossier-field';
import { FixAssetGainsCard } from './fix-asset-gains-card';
import { FIX_GAINS_ANCHOR } from './misconfiguration-finding-dossier';
import { MonoChip } from './mono-chip';

const capabilityChipLabel = (capability: { externalId: string, name: string }): string => `${capability.externalId} ${capability.name}`;

const FieldGrid: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <div className="grid grid-cols-2 gap-x-6 gap-y-4">{children}</div>
);

const CardFooterLink: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <div className="mt-auto border-t pt-4" style={{ borderColor: 'var(--border-elevation-subtle-soft)' }}>{children}</div>
);

const linkClassName = 'inline-flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline';

interface TestSawCardProps {
  check: MisconfigurationCheck,
  port: number | null,
  firstSeen: Date | string | null,
  lastSeen: Date | string | null,
  reading: string | null,
  testLink: string | null,
}

const TestSawCard: FunctionComponent<TestSawCardProps> = ({ check, port, firstSeen, lastSeen, reading, testLink }) => (
  <DossierCard label={t`What the test saw`} className="h-full">
    <FieldGrid>
      <DossierField label={t`Test`}><MonoChip>{check}</MonoChip></DossierField>
      <DossierField label={t`Port`}>{port === null ? <EmptyValue /> : <MonoChip>{port}</MonoChip>}</DossierField>
      <DossierField label={t`First seen`}>{firstSeen === null ? <EmptyValue /> : <Chip label={formatDate(firstSeen)} />}</DossierField>
      <DossierField label={t`Last seen`}>{lastSeen === null ? <EmptyValue /> : <Chip label={formatDate(lastSeen)} />}</DossierField>
      <DossierField label={t`Test reading`} className="col-span-2">
        {reading === null ? <EmptyValue /> : <Chip label={reading} />}
      </DossierField>
    </FieldGrid>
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

/** The asset's latest test of a measured control or layer decides it, whatever state a person set the finding to. */
const MeasuredEffectChip: FunctionComponent<{ supportingAssetId: string, target: MisconfigurationTarget }> = ({ supportingAssetId, target }) => {
  const trpc = useTRPC();
  const { data: verdict } = useQuery(trpc.crqIndicators.getAssetControlVerdict.queryOptions({
    supportingAssetId,
    capabilityExternalId: target.capability.externalId,
  }));
  const isLayer = target.control !== null;
  switch (verdict) {
    case undefined:
      return null;
    case 'failed':
      return <Chip severity="critical" label={isLayer ? t`Fails the layer` : t`Fails the control`} />;
    case 'passed':
      return <Chip severity="low" label={isLayer ? t`Passes the layer` : t`Passes the control`} />;
    case 'expired':
      return <Chip label={t`Its latest test has expired`} />;
    case 'untested':
    case null:
      return <Chip label={t`Not tested`} />;
  }
};

/** What the misconfiguration does on its asset to the control or layer it counts against. */
const EffectChip: FunctionComponent<{ supportingAssetId: string, target: MisconfigurationTarget, dismissed: boolean }> = ({ supportingAssetId, target, dismissed }) => {
  if (target.measured) {
    return <MeasuredEffectChip supportingAssetId={supportingAssetId} target={target} />;
  }
  return dismissed
    ? <Chip label={t`Counts for nothing while set aside`} />
    : <Chip severity="medium" label={t`Lowers its tested efficacy`} />;
};

const CountsAgainstCard: FunctionComponent<{
  tenantId: string,
  supportingAssetId: string,
  targets: Array<MisconfigurationTarget> | undefined,
  dismissed: boolean,
}> = ({ tenantId, supportingAssetId, targets, dismissed }) => {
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
        <CardFooterLink>
          <Link to="/$tenantId/{-$organizationId}/settings/engine/measurement-rules" params={{ tenantId }} className={linkClassName}>
            <Trans>See the measurement rules</Trans>
          </Link>
        </CardFooterLink>
      </DossierCard>
    );
  }
  return (
    <DossierCard label={label} className="h-full">
      <FieldGrid>
        {target.control !== null && (
          <DossierField label={t`Layer`}><Chip label={capabilityChipLabel(target.capability)} /></DossierField>
        )}
        <DossierField label={t`Control`}><Chip label={capabilityChipLabel(target.control ?? target.capability)} /></DossierField>
        <DossierField label={t`Measurement rule`}><Chip label={target.ruleName} /></DossierField>
        <DossierField label={t`On this asset`}><EffectChip supportingAssetId={supportingAssetId} target={target} dismissed={dismissed} /></DossierField>
        {others.length > 0 && (
          <DossierField label={t`Also counts against`} className="col-span-2">
            {others.map((other) => <Chip key={other.capability.id} label={capabilityChipLabel(other.capability)} />)}
          </DossierField>
        )}
      </FieldGrid>
      <CardFooterLink>
        <Link to="/$tenantId/{-$organizationId}/controls/$controlId" params={{ tenantId, controlId: target.capability.id }} className={linkClassName}>
          {target.control === null ? <Trans>See the control</Trans> : <Trans>See the layer</Trans>}
        </Link>
      </CardFooterLink>
    </DossierCard>
  );
};

interface MisconfigurationOverviewProps {
  evidenceId: string,
  tenantId: string,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
}

export const MisconfigurationOverview: FunctionComponent<MisconfigurationOverviewProps> = ({ evidenceId, tenantId, check, kind }) => {
  const trpc = useTRPC();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());
  const { data: targets } = useQuery(trpc.measurementRules.getMisconfigurationTargets.queryOptions({ check, kind }));

  if (!finding) {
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
  const reading = primarySource?.reason ? testReadingOf(primarySource.reason) : '';

  return (
    <div className="flex flex-col gap-5">
      <div className="grid items-stretch gap-5 [grid-template-columns:repeat(auto-fit,minmax(30rem,1fr))]">
        <TestSawCard
          check={check}
          port={finding.misconfigurationPort}
          firstSeen={getFindingFirstSeen(finding.history)}
          // The latest of every test the finding's sources sent, which the sync advances on each of them.
          lastSeen={finding.evaluatedAt}
          reading={reading === '' ? null : reading}
          testLink={testLink}
        />
        <CountsAgainstCard
          tenantId={tenantId}
          supportingAssetId={finding.supportingAssetId}
          targets={targets}
          dismissed={finding.currentState === 'dismissed'}
        />
      </div>
      {/* Only a measured control's check has a lever to fix: an OpenAEV weakness measures none. */}
      {check === 'tls-pqc' && (
        <div id={FIX_GAINS_ANCHOR} className="scroll-mt-4">
          <FixAssetGainsCard supportingAssetId={finding.supportingAssetId} checkName={check} kind={kind} />
        </div>
      )}
    </div>
  );
};
