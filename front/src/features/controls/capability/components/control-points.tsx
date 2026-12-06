import { Button, Chip, Icon, Text } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../../components/ui/data-table-types';
import type { CapabilityDetail } from '../types/capability';
import type { ControlPoint, OneOffTest } from '../utils/control-points-utils';
import type { MeasurementRule } from '../../../measurement-rules/measurement-rules-utils';
import { ConfirmDialog } from '../../../../components/shared/confirm-dialog';
import { SectionCard, TooltipHint, TooltipHintProvider } from '../../../../components/shared';
import { IconActions, IconActionsItem } from '../../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../../components/ui/empty-value';
import { useTRPC } from '../../../../lib';
import { formatDateMinute, openaevLink } from '../../../../utils';
import { misconfigurationCheckLabel, misconfigurationKindLabel } from '../../../finding-detail/misconfiguration-vocabulary';
import { ExternalLink } from '../../../supporting-assets/components/check-verdict-source';
import { useOpenaevConnector } from '../hooks/use-capability-validation';
import { controlPointOriginLabel } from '../ui/control-point-origin';
import { RunResult } from '../ui/run-result';
import { attachTargetsOf, controlPointRowId, misconfigurationRulesAgainst, oneOffTestLink } from '../utils/control-points-utils';
import { AttachControlPointDrawer } from './attach-control-point-drawer';
import { ControlPointDrawer } from './control-point-drawer';

/** `id` names the row, a scenario and what it measures; `point` keeps the control point as served. */
type PointRow = ControlPoint & { id: string, point: ControlPoint };
type OneOffRow = OneOffTest & { id: string };
type RuleRow = MeasurementRule;

const ScenarioCell: FunctionComponent<{ point: ControlPoint, showCapability: boolean }> = ({ point, showCapability }) => {
  const capabilityName = point.capability.name;
  return (
    <span className="flex min-w-0 flex-col gap-0.5 whitespace-normal">
      <span className="flex items-center gap-1.5">
        <span className="min-w-0 truncate">{point.name}</span>
        {point.goneAt !== null && <Chip label={t({ message: 'Gone', context: 'openaev scenario' })} />}
      </span>
      {showCapability && (
        <Text as="span" variant="content-caption" className="text-default-secondary">{t`Measures ${capabilityName}`}</Text>
      )}
    </span>
  );
};

const DateCell: FunctionComponent<{ date: string | null }> = ({ date }) => (date === null ? <EmptyValue /> : <span>{formatDateMinute(date)}</span>);

const ControlPointsTable: FunctionComponent<{
  capability: CapabilityDetail,
  points: Array<ControlPoint>,
  isLoading: boolean,
  openaevUrl: string | null,
  onOpen: (rowId: string) => void,
  onDetach: (point: ControlPoint) => void,
}> = ({ capability, points, isLoading, openaevUrl, onOpen, onDetach }) => {
  const rows: Array<PointRow> = points.map((point) => ({ ...point, id: controlPointRowId(point), point }));
  const columns: Array<ColumnDefWithOptionsHeader<PointRow, unknown>> = [
    {
      id: 'name',
      header: t`OpenAEV scenario`,
      size: 260,
      cell: ({ row }): ReactElement => <ScenarioCell point={row.original} showCapability={row.original.capability.id !== capability.id} />,
    },
    {
      id: 'origin',
      header: t`Origin`,
      size: 220,
      cell: ({ row }): ReactElement => <span className="block min-w-0 truncate">{controlPointOriginLabel(row.original)}</span>,
    },
    {
      id: 'injectors',
      header: t`Injectors`,
      size: 140,
      cell: ({ row }): ReactElement => (row.original.injectorTypes.length === 0
        ? <EmptyValue />
        : <span className="block min-w-0 truncate font-mono text-xs">{row.original.injectorTypes.join(', ')}</span>),
    },
    {
      id: 'assets',
      header: t`Targeted assets`,
      size: 130,
      cell: ({ row }): ReactElement => (row.original.lastRun === null
        ? <EmptyValue />
        : <span className="tabular-nums">{row.original.lastRun.assets}</span>),
    },
    { id: 'lastRun', header: t`Last run`, size: 170, cell: ({ row }): ReactElement => <DateCell date={row.original.lastRunAt ?? row.original.lastRun?.ranAt ?? null} /> },
    { id: 'nextRun', header: t`Next run`, size: 170, cell: ({ row }): ReactElement => <DateCell date={row.original.nextRunAt} /> },
    { id: 'result', header: t`Last result`, size: 220, cell: ({ row }): ReactElement => <RunResult result={row.original.lastRun} /> },
    {
      id: 'openaev',
      header: '',
      size: 96,
      enableHiding: false,
      enableResizing: false,
      // The menu renders in a portal, whose clicks still bubble to the row and would open its drawer.
      cell: ({ row }): ReactElement => {
        const { point } = row.original;
        const href = point.goneAt === null ? openaevLink(openaevUrl, point.openaevTenantId, { kind: 'scenario', scenarioId: point.openaevScenarioId }) : null;
        const name = point.name;
        return (
          <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
            {href !== null && <ExternalLink href={href} label={t`Open ${name} in OpenAEV`}>{null}</ExternalLink>}
            <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-filigran-brand-primary" />}>
              <IconActionsItem startIcon={<Icon name="unlink" size={16} />} onClick={() => onDetach(point)}>
                {t`Detach`}
              </IconActionsItem>
            </IconActions>
          </div>
        );
      },
    },
  ];
  return (
    <DataPageLayout
      data={rows}
      columns={columns}
      storageKey="control-points"
      isLoading={isLoading}
      enableSorting={false}
      hideToolbar
      fixedColumnWidths
      onClickRow={(row) => onOpen(row.original.id)}
      emptyState={(
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No OpenAEV scenario measures this control. Attach one here, or add a measurement rule under Settings, Engine.</Trans>
        </Text>
      )}
    />
  );
};

const OneOffTestsTable: FunctionComponent<{ tests: Array<OneOffTest>, isLoading: boolean, openaevUrl: string | null }> = ({ tests, isLoading, openaevUrl }) => {
  const columns: Array<ColumnDefWithOptionsHeader<OneOffRow, unknown>> = [
    { id: 'checkedAt', header: t`Checked on`, size: 200, cell: ({ row }): ReactElement => <DateCell date={row.original.checkedAt} /> },
    { id: 'assets', header: t`Assets`, size: 100, cell: ({ row }): ReactElement => <span className="tabular-nums">{row.original.assets}</span> },
    { id: 'result', header: t`Result`, size: 240, cell: ({ row }): ReactElement => <RunResult result={row.original} /> },
    {
      id: 'openaev',
      header: t`In OpenAEV`,
      size: 260,
      cell: ({ row }): ReactElement => {
        const test = row.original;
        const href = oneOffTestLink(openaevUrl, test);
        if (href === null) {
          return test.injectGone
            ? (
              <TooltipHint hint={t`OpenAEV relaunched this atomic testing under a new id. Its assets keep their results on the Assets tab.`}>
                <span className="text-default-secondary">{t`Relaunched`}</span>
              </TooltipHint>
            )
            : <EmptyValue />;
        }
        return test.injectGone
          ? <ExternalLink href={href} label={t`Open the tested asset in OpenAEV`}>{t`Tested asset`}</ExternalLink>
          : <ExternalLink href={href} label={t`Open the atomic testing in OpenAEV`}>{t`Atomic testing`}</ExternalLink>;
      },
    },
  ];
  return (
    <DataPageLayout
      data={tests.map((test) => ({ ...test, id: test.injectId }))}
      columns={columns}
      storageKey="control-one-off-tests"
      isLoading={isLoading}
      enableSorting={false}
      hideToolbar
      fixedColumnWidths
      emptyState={(
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No one-off test, an OpenAEV atomic testing, has measured this control.</Trans>
        </Text>
      )}
    />
  );
};

const MisconfigurationRulesTable: FunctionComponent<{ rules: Array<RuleRow>, isLoading: boolean, capabilityNames: ReadonlyMap<string, string> }> = ({ rules, isLoading, capabilityNames }) => {
  const columns: Array<ColumnDefWithOptionsHeader<RuleRow, unknown>> = [
    {
      id: 'kind',
      header: t`Kind`,
      size: 300,
      cell: ({ row }): ReactElement => (row.original.misconfigurationKind === null
        ? <EmptyValue />
        : <span className="block min-w-0 truncate">{misconfigurationKindLabel(row.original.misconfigurationKind)}</span>),
    },
    {
      id: 'source',
      header: t`Source`,
      size: 160,
      cell: ({ row }): ReactElement => (row.original.misconfigurationCheck === null
        ? <EmptyValue />
        : <span>{misconfigurationCheckLabel(row.original.misconfigurationCheck)}</span>),
    },
    {
      id: 'target',
      header: t`Counts against`,
      size: 220,
      cell: ({ row }): ReactElement => <span className="block min-w-0 truncate">{capabilityNames.get(row.original.capabilityId) ?? row.original.capabilityExternalId}</span>,
    },
    {
      id: 'rule',
      header: t`Rule`,
      size: 300,
      cell: ({ row }): ReactElement => (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate">{row.original.name}</span>
          {row.original.isDefault && <Chip label={t({ message: 'Default', context: 'measurement rule' })} />}
        </span>
      ),
    },
  ];
  return (
    <DataPageLayout
      data={rules}
      columns={columns}
      storageKey="control-misconfiguration-rules"
      isLoading={isLoading}
      enableSorting={false}
      hideToolbar
      fixedColumnWidths
      emptyState={(
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No misconfiguration kind counts against this control.</Trans>
        </Text>
      )}
    />
  );
};

/**
 * The OpenAEV tests measuring a control and its layers: the scenarios attached to them, by hand or by
 * a measurement rule, the one-off tests that counted, and the misconfiguration kinds counted against
 * them. A scenario row opens its drawer through the address.
 */
export const ControlPoints: FunctionComponent<{
  capability: CapabilityDetail,
  openPointId: string | undefined,
  onOpenPoint: (rowId: string | undefined) => void,
}> = ({ capability, openPointId, onOpenPoint }) => {
  const trpc = useTRPC();
  const { url: openaevUrl } = useOpenaevConnector();
  const [isAttaching, setIsAttaching] = useState(false);
  const [detaching, setDetaching] = useState<ControlPoint | null>(null);
  const points = useQuery(trpc.controlCapabilities.getControlPoints.queryOptions({ capabilityId: capability.id }));
  const oneOffTests = useQuery(trpc.controlCapabilities.getOneOffTests.queryOptions({ capabilityId: capability.id }));
  const rules = useQuery(trpc.measurementRules.listMeasurementRules.queryOptions());
  const detach = useMutation(trpc.controlCapabilities.detachControlPoint.mutationOptions({
    meta: { successMessage: msg`OpenAEV scenario detached. No rule attaches it again.` },
  }));

  const control = { id: capability.id, externalId: capability.externalId, name: capability.name };
  const members = [control, ...capability.layers];
  const capabilityNames = new Map(members.map((member) => [member.id, member.name]));
  const targets = attachTargetsOf(control, capability.layers);
  const openPoint = points.data?.find((point) => controlPointRowId(point) === openPointId);
  const detachingName = detaching?.name ?? '';
  const detachingFrom = detaching?.capability.name ?? '';

  if (points.isError) {
    return (
      <Text variant="content-compact" role="alert" className="text-default-secondary">
        <Trans>The control points of this control could not be read. Reload the page to try again.</Trans>
      </Text>
    );
  }

  return (
    <TooltipHintProvider>
      <div className="flex flex-col gap-6">
        <SectionCard
          title={t`Control points`}
          titleVariant="heading"
          headerAction={targets.length > 0 && <Button onClick={() => setIsAttaching(true)}>{t`Attach an OpenAEV scenario`}</Button>}
        >
          <ControlPointsTable
            capability={capability}
            points={points.data ?? []}
            isLoading={points.isPending}
            openaevUrl={openaevUrl}
            onOpen={onOpenPoint}
            onDetach={setDetaching}
          />
        </SectionCard>

        <SectionCard title={t`One-off tests`} titleVariant="heading">
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>Atomic testings run in OpenAEV outside any scenario. Each counts once, until its result expires.</Trans>
          </Text>
          <OneOffTestsTable tests={oneOffTests.data ?? []} isLoading={oneOffTests.isPending} openaevUrl={openaevUrl} />
        </SectionCard>

        <SectionCard title={t`Misconfigurations counted against this control`} titleVariant="heading">
          <MisconfigurationRulesTable
            rules={misconfigurationRulesAgainst(rules.data ?? [], members.map((member) => member.id))}
            isLoading={rules.isPending}
            capabilityNames={capabilityNames}
          />
        </SectionCard>
      </div>

      {openPoint !== undefined && <ControlPointDrawer point={openPoint} onClose={() => onOpenPoint(undefined)} />}
      {isAttaching && <AttachControlPointDrawer targets={targets} onClose={() => setIsAttaching(false)} />}
      <ConfirmDialog
        open={detaching !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDetaching(null);
          }
        }}
        onConfirm={() => {
          if (detaching !== null) {
            detach.mutate({ controlPointId: detaching.id, capabilityId: detaching.capability.id });
          }
        }}
        title={t`Detach “${detachingName}”?`}
        description={t`Its simulations stop measuring ${detachingFrom}, and no measurement rule attaches it again until a person does.`}
        submitButtonText={<Trans>Detach</Trans>}
      />
    </TooltipHintProvider>
  );
};
