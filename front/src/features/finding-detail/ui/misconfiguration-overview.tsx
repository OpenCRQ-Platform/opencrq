import { Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { UNCLASSIFIED_ASSET_CATEGORY, UNRECOGNISED_LINE_KIND } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { MisconfigurationTarget } from '../misconfiguration-reading-utils';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { stateDurationLabel } from '../../finding-score';
import { getFindingStateSince } from '../../supporting-assets/finding-dates-utils';
import { testLinkOf, testLinksOf } from '../misconfiguration-reading-utils';
import { MISCONFIGURATION_FLAW_KIND, unrecognisedLinesText } from '../misconfiguration-vocabulary';
import { CheckActivityCard, CheckResultChip, ConfigurationCheckCard, DossierCardFooter, DossierCardGrid, dossierLinkClassName, OpenTestLink } from './configuration-check-cards';
import { DossierCard } from './dossier-card';
import { DossierField } from './dossier-field';
import { FindingActivityCard } from './finding-activity-card';
import { FindingDescriptionCard } from './finding-description-card';
import { FindingInstanceCard } from './finding-instance-card';

export const capabilityChipLabel = (capability: { externalId: string, name: string }): string => `${capability.externalId} ${capability.name}`;

export const CHECK_RUNS_LIMIT = 100;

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

const MeasurementRulesLink: FunctionComponent<{ tenantId: string }> = ({ tenantId }) => (
  <Link to="/$tenantId/{-$organizationId}/settings/engine/measurement-rules" params={{ tenantId }} className={dossierLinkClassName}>
    <Trans>See the measurement rules</Trans>
  </Link>
);

export const MisconfigurationControlsCard: FunctionComponent<{ evidenceId: string, tenantId: string, check: MisconfigurationCheck, kind: MisconfigurationKind }> = ({
  evidenceId, tenantId, check, kind,
}) => {
  const trpc = useTRPC();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: targets } = useQuery(trpc.measurementRules.getMisconfigurationTargets.queryOptions({ check, kind }));
  const label = t`What it counts against`;
  if (!finding || targets === undefined) {
    return <DossierCard label={label}>{null}</DossierCard>;
  }
  const [target, ...others] = targets;
  if (target === undefined) {
    return (
      <DossierCard label={label}>
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>Nothing: no measurement rule counts this check against a control, so it changes no risk figure.</Trans>
        </Text>
        <DossierCardFooter><MeasurementRulesLink tenantId={tenantId} /></DossierCardFooter>
      </DossierCard>
    );
  }
  return (
    <DossierCard label={label}>
      <DossierCardGrid>
        <DossierField label={t`Control`}>
          <Link to="/$tenantId/{-$organizationId}/controls/$controlId" params={{ tenantId, controlId: (target.control ?? target.capability).id }} className={dossierLinkClassName}>
            {capabilityChipLabel(target.control ?? target.capability)}
          </Link>
        </DossierField>
        {target.control !== null && (
          <DossierField label={t`Layer`}>
            <Link to="/$tenantId/{-$organizationId}/controls/$controlId" params={{ tenantId, controlId: target.capability.id }} className={dossierLinkClassName}>
              {capabilityChipLabel(target.capability)}
            </Link>
          </DossierField>
        )}
        <DossierField label={t`Measurement rule`}><Chip label={target.ruleName} /></DossierField>
        <DossierField label={t`On this asset`}>
          <EffectChip supportingAssetId={finding.supportingAssetId} target={target} dismissed={finding.currentState === 'dismissed'} />
        </DossierField>
        {others.length > 0 && (
          <DossierField label={t`Also counts against`} className="col-span-2">
            {others.map((other) => <Chip key={other.capability.id} label={capabilityChipLabel(other.capability)} />)}
          </DossierField>
        )}
      </DossierCardGrid>
      <DossierCardFooter><MeasurementRulesLink tenantId={tenantId} /></DossierCardFooter>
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
  const { data: runs } = useQuery(trpc.supportingAssets.listEvidenceRuns.queryOptions({ evidenceId, limit: CHECK_RUNS_LIMIT }));
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());

  if (!finding) {
    return null;
  }
  const latest = finding.history.at(-1) ?? null;
  const state = finding.currentState ?? 'applicable';
  const latestRun = runs?.at(0) ?? null;
  const failed = runs === undefined ? null : latestRun === null ? null : latestRun.isExposed;
  // Sources come back oldest-first, so the one shown does not change between two identical requests.
  const reason = finding.sources.at(0)?.reason ?? null;
  // OpenAEV's own sentence, whole and untranslated; a pass reports none.
  const description = reason === null || failed === false ? null : (kind === UNRECOGNISED_LINE_KIND ? unrecognisedLinesText(reason) : reason);
  const testedAt = latestRun?.observedAt ?? finding.evaluatedAt;

  return (
    <div className="flex flex-col gap-5">
      {description !== null && <FindingDescriptionCard description={description} />}
      <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(30rem,1fr))]">
        <ConfigurationCheckCard
          check={check}
          kind={kind}
          linkToUnique
          footer={<OpenTestLink href={testLinkOf(testLinksOf(finding, connectorsStatus?.openaev.url ?? null))} />}
        >
          <DossierField label={t`Tested on`}>{testedAt === null ? <EmptyValue /> : <span>{formatDate(testedAt)}</span>}</DossierField>
          <DossierField label={t`Result`}>{runs === undefined ? null : <CheckResultChip failed={failed} />}</DossierField>
        </ConfigurationCheckCard>
        <FindingInstanceCard
          className="h-full"
          tenantId={tenantId}
          supportingAssetId={finding.supportingAssetId}
          assetName={{ name: finding.assetName, derivedName: finding.assetDerivedName }}
          assetCategoryId={finding.assetCategoryId ?? UNCLASSIFIED_ASSET_CATEGORY}
          software={[]}
          sources={finding.sources.flatMap((source) => (source.source ? [source.source] : []))}
          reportedBy={finding.userName}
          firstSeen={finding.history.at(0)?.stateChangedAt ?? finding.createdAt}
          lastSeen={finding.evaluatedAt}
          state={state}
          stateOrigin={latest?.origin ?? null}
          dismissalType={latest?.dismissalType ?? null}
          dismissalReasonCode={latest?.dismissalReasonCode ?? null}
          stateDuration={stateDurationLabel(state, getFindingStateSince(finding.history), { kind: MISCONFIGURATION_FLAW_KIND, latest })}
          kind={MISCONFIGURATION_FLAW_KIND}
        />
      </div>
      <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(30rem,1fr))]">
        <CheckActivityCard className="h-full" runs={runs} complete={runs !== undefined && runs.length < CHECK_RUNS_LIMIT} shown={5} />
        <FindingActivityCard className="h-full" history={finding.history} kind={MISCONFIGURATION_FLAW_KIND} />
      </div>
    </div>
  );
};
