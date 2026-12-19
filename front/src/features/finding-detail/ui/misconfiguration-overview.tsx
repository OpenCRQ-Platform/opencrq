import { Chip, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCategory } from '@app/module/client';
import { UNCLASSIFIED_ASSET_CATEGORY } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { CheckRef } from '../check-ref';
import type { MisconfigurationTarget } from '../misconfiguration-reading-utils';
import { ControlIdPill, CutText, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { mappingOriginsText } from '../../definition-mapping/definition-mapping-vocabulary';
import { stateDurationLabel } from '../../finding-score';
import { ProtectingControlDrawer } from '../../supporting-assets/components/protecting-control-drawer';
import { getFindingStateSince } from '../../supporting-assets/finding-dates-utils';
import { checkRefInput, isCheckNameRef } from '../check-ref';
import { targetDrawerControlId } from '../finding-controls-utils';
import { checkRefFlawKind } from '../misconfiguration-vocabulary';
import { useCheckName } from '../use-check-name';
import { DossierCardFooter, dossierLinkClassName } from './configuration-check-cards';
import { FindingInstanceCard } from './finding-instance-card';
import { ConfigurationWhatItIs } from './finding-what-it-is-cards';
import { useAssetControlDrawer } from './use-asset-control-drawer';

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

/** What the misconfiguration does on its asset to the control or layer it counts against: nothing on a family the target does not protect. */
const EffectChip: FunctionComponent<{ supportingAssetId: string, assetCategoryId: AssetCategory, target: MisconfigurationTarget, dismissed: boolean }> = ({
  supportingAssetId, assetCategoryId, target, dismissed,
}) => {
  if (!target.families.includes(assetCategoryId)) {
    return <Chip label={t({ message: 'Does not count', context: 'finding control effect' })} />;
  }
  if (target.measured) {
    return <MeasuredEffectChip supportingAssetId={supportingAssetId} target={target} />;
  }
  return dismissed
    ? <Chip label={t`Counts for nothing while set aside`} />
    : <Chip severity="medium" label={t`Lowers its tested efficacy`} />;
};

const MeasurementRulesLink: FunctionComponent<{ tenantId: string }> = ({ tenantId }) => (
  <Link to="/$tenantId/{-$organizationId}/settings/engine/measurement-rules" params={{ tenantId }} className={dossierLinkClassName}>
    <Trans>See the mapping rules</Trans>
  </Link>
);

type TargetRow = MisconfigurationTarget & { id: string };

const targetColumns = (supportingAssetId: string, assetCategoryId: AssetCategory, dismissed: boolean): Array<ColumnDefWithOptionsHeader<TargetRow, unknown>> => [
  {
    id: 'externalId',
    header: t`ID`,
    size: 110,
    cell: ({ row }): ReactElement => <ControlIdPill externalId={row.original.capability.externalId} />,
  },
  {
    id: 'name',
    header: t`Control or layer`,
    size: 280,
    cell: ({ row }): ReactElement => <CutText value={row.original.capability.name} className="font-medium" />,
  },
  {
    id: 'layerOf',
    header: t`Layer of`,
    size: 120,
    cell: ({ row }): ReactElement => (row.original.control === null ? <EmptyValue /> : <ControlIdPill externalId={row.original.control.externalId} />),
  },
  {
    id: 'origin',
    header: t`Origin`,
    size: 320,
    cell: ({ row }): ReactElement => <CutText value={mappingOriginsText(row.original.origins)} />,
  },
  {
    id: 'effect',
    header: t`On this asset`,
    size: 240,
    cell: ({ row }): ReactElement => <EffectChip supportingAssetId={supportingAssetId} assetCategoryId={assetCategoryId} target={row.original} dismissed={dismissed} />,
  },
];

const MisconfigurationTargetsTable: FunctionComponent<{
  tenantId: string,
  supportingAssetId: string,
  assetCategoryId: AssetCategory,
  dismissed: boolean,
  targets: Array<MisconfigurationTarget> | undefined,
}> = ({ tenantId, supportingAssetId, assetCategoryId, dismissed, targets }) => {
  const { open, drawer } = useAssetControlDrawer(supportingAssetId);
  const rows = (targets ?? []).map((target) => ({ ...target, id: target.capability.id }));
  return (
    <TooltipHintProvider>
      <Paper elevation={1} className="flex flex-col gap-4 p-6">
        <DataPageLayout
          data={rows}
          columns={targetColumns(supportingAssetId, assetCategoryId, dismissed)}
          storageKey="finding-misconfiguration-targets"
          isLoading={targets === undefined}
          enableSorting={false}
          hidePagination
          fixedColumnWidths
          onClickRow={({ original }) => open(targetDrawerControlId(original))}
        />
        {targets?.length === 0 && (
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>Nothing: no measurement rule counts this check against a control, so it changes no risk figure.</Trans>
          </Text>
        )}
        <DossierCardFooter><MeasurementRulesLink tenantId={tenantId} /></DossierCardFooter>
      </Paper>
      <ProtectingControlDrawer {...drawer} tenantId={tenantId} />
    </TooltipHintProvider>
  );
};

export const MisconfigurationControlsCard: FunctionComponent<{ evidenceId: string, tenantId: string, checkRef: CheckRef }> = ({
  evidenceId, tenantId, checkRef,
}) => {
  const trpc = useTRPC();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: targets } = useQuery({
    ...trpc.measurementRules.getMisconfigurationTargets.queryOptions(checkRefInput(checkRef)),
    enabled: finding !== undefined,
  });
  if (!finding) {
    return null;
  }
  return (
    <MisconfigurationTargetsTable
      tenantId={tenantId}
      supportingAssetId={finding.supportingAssetId}
      assetCategoryId={finding.assetCategoryId}
      dismissed={finding.currentState === 'dismissed'}
      targets={targets}
    />
  );
};

interface MisconfigurationOverviewProps {
  evidenceId: string,
  tenantId: string,
  checkRef: CheckRef,
}

/** What the misconfiguration or the compliance check is, then its state on this asset. */
export const MisconfigurationOverview: FunctionComponent<MisconfigurationOverviewProps> = ({ evidenceId, tenantId, checkRef }) => {
  const trpc = useTRPC();
  const name = useCheckName(checkRef);
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: observed } = useQuery(trpc.supportingAssets.listEvidenceObservations.queryOptions({ evidenceId }));

  if (!finding) {
    return null;
  }
  const latest = finding.history.at(-1) ?? null;
  const state = finding.currentState ?? 'applicable';

  return (
    <>
      <ConfigurationWhatItIs
        tenantId={tenantId}
        checkRef={checkRef}
        name={name}
        description={finding.descriptions.at(0)?.description ?? null}
        observations={observed?.observations}
      />
      <FindingInstanceCard
        tenantId={tenantId}
        supportingAssetId={finding.supportingAssetId}
        assetName={{ name: finding.assetName, derivedName: finding.assetDerivedName }}
        assetCategoryId={finding.assetCategoryId ?? UNCLASSIFIED_ASSET_CATEGORY}
        software={[]}
        tags={finding.tags}
        firstSeen={finding.history.at(0)?.stateChangedAt ?? finding.createdAt}
        lastSeen={finding.evaluatedAt}
        state={state}
        stateOrigin={latest?.origin ?? null}
        dismissalType={latest?.dismissalType ?? null}
        dismissalReasonCode={latest?.dismissalReasonCode ?? null}
        stateDuration={stateDurationLabel(state, getFindingStateSince(finding.history), { kind: checkRefFlawKind(checkRef), latest })}
        kind={checkRefFlawKind(checkRef)}
        test={isCheckNameRef(checkRef)}
      />
    </>
  );
};
