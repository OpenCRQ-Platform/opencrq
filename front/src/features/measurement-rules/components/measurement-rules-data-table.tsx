import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { Icon, Switch, Text } from '@filigran/design-system';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { MeasurementRule } from '../measurement-rules-utils';
import { DetailPageLayout, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { ListEmptyCard } from '../../../components/ui/list-empty-card';
import { useConfirmationDialog, useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { OneLineChips } from '../../asset-dependencies/components/one-line-chips';
import { misconfigurationKindLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { measurementRulesListSearchSchema } from '../measurement-rules-list-search';
import { conditionSummaries, controlOfTarget, countsAgainstOptions, targetLabel } from '../measurement-rules-utils';
import { MeasurementRuleDrawer } from './measurement-rule-drawer';
import { MEASUREMENT_RULE_COLUMN_SIZES } from './measurement-rules-table-columns';

const CutText = ({ value, className }: { value: string, className?: string }): ReactElement => (
  <TooltipHint hint={value}>
    <span className={`block min-w-0 truncate ${className ?? ''}`}>{value}</span>
  </TooltipHint>
);

const typeLabel = (type: MeasurementRule['type']): string => (type === 'openaev_scenario' ? t`OpenAEV scenario` : t`Misconfiguration`);

type Editor = { rule: MeasurementRule | null } | null;

/** Read by every member, while only a holder of the right to manage security creates, edits, enables or deletes a rule. */
export const MeasurementRulesDataTable: FunctionComponent = () => {
  const trpc = useTRPC();
  const { data: hasManageSecurity } = useQuery(trpc.capabilities.hasManageSecurity.queryOptions());
  const canEdit = hasManageSecurity === true;
  const { data: rules, isLoading } = useQuery(trpc.measurementRules.listMeasurementRules.queryOptions());
  const { data: options } = useQuery(trpc.measurementRules.getMeasurementRuleOptions.queryOptions());
  const [editor, setEditor] = useState<Editor>(null);
  const confirmationDialog = useConfirmationDialog();

  const deleteRules = useMutation(trpc.measurementRules.deleteMeasurementRules.mutationOptions({
    meta: { successMessage: msg`Rule deleted. What a person attached by hand stays.` },
  }));
  const setEnabled = useMutation(trpc.measurementRules.setMeasurementRuleEnabled.mutationOptions({
    meta: { successMessage: msg`Rule updated. It applies now and at every sync.` },
  }));

  const { filters, setFilters } = useUrlListFilters(measurementRulesListSearchSchema);
  const allTargets = options?.targets.misconfiguration ?? [];
  const targets = new Map(allTargets.map((target) => [target.id, targetLabel(target)]));
  const targetOf = (rule: MeasurementRule) => targets.get(rule.capabilityId) ?? rule.capabilityExternalId;
  const countsAgainst = filters.countsAgainst;
  // A control no rule counts against yet is still a choice: the list then says nothing counts against it.
  const controlOptions = countsAgainstOptions([...(rules ?? []), ...(countsAgainst === undefined ? [] : [{ capabilityId: countsAgainst }])], allTargets);
  const shownRules = countsAgainst === undefined
    ? rules ?? []
    : (rules ?? []).filter((rule) => controlOfTarget(rule.capabilityId, allTargets) === countsAgainst);

  const labels = {
    glob: (pattern: string) => t`Name ${pattern}`,
    regex: (pattern: string) => t`Name matches /${pattern}/`,
    tag: (name: string) => t`Tag ${name}`,
    injector: (injectorType: string) => t`Contains an inject of ${injectorType}`,
    misconfiguration: (check: MisconfigurationCheck, kind: MisconfigurationKind) => `${check} · ${misconfigurationKindLabel(kind)}`,
  };

  const handleDeleteConfirm = () => {
    const id = confirmationDialog.confirm();
    if (id) {
      deleteRules.mutate([id]);
    }
  };

  const columns: Array<ColumnDefWithOptionsHeader<MeasurementRule, unknown>> = [
    {
      id: 'name',
      accessorKey: 'name',
      header: t`Name`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.name,
      cell: ({ row }): ReactElement => <CutText value={row.original.name} className="font-medium" />,
    },
    {
      id: 'type',
      accessorFn: (row) => typeLabel(row.type),
      header: t`Type`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.type,
      cell: ({ row }): ReactElement => <CutText value={typeLabel(row.original.type)} />,
    },
    {
      id: 'conditions',
      accessorFn: (row) => conditionSummaries(row, labels).join(', '),
      enableSorting: false,
      header: t`Conditions`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.conditions,
      cell: ({ row }): ReactElement => (
        <OneLineChips items={conditionSummaries(row.original, labels).map((summary) => ({ key: summary, label: summary }))} />
      ),
    },
    {
      id: 'target',
      accessorFn: targetOf,
      header: t`Control or layer`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.target,
      cell: ({ row }): ReactElement => <CutText value={targetOf(row.original)} />,
    },
    {
      id: 'matchCount',
      accessorKey: 'matchCount',
      header: t`Matches`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.matchCount,
      cell: ({ row }): ReactElement => (
        <TooltipHint hint={row.original.type === 'openaev_scenario'
          ? t`OpenAEV scenarios its conditions match`
          : t`Open findings of this kind`}
        >
          <span>{row.original.matchCount}</span>
        </TooltipHint>
      ),
    },
    {
      id: 'enabled',
      accessorFn: (row) => (row.enabled ? 1 : 0),
      header: t`Enabled`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.enabled,
      cell: ({ row }): ReactElement => {
        const ruleName = row.original.name;
        return (
          // The switch's click would otherwise bubble to the row and open the editor.
          <div onClick={(event) => event.stopPropagation()}>
            <Switch
              checked={row.original.enabled}
              disabled={!canEdit || setEnabled.isPending}
              onCheckedChange={(enabled) => setEnabled.mutate({ id: row.original.id, enabled })}
              aria-label={row.original.enabled ? t`Disable the rule ${ruleName}` : t`Enable the rule ${ruleName}`}
            />
          </div>
        );
      },
    },
    ...(canEdit ? [{
      id: 'actions',
      header: '',
      size: MEASUREMENT_RULE_COLUMN_SIZES.actions,
      enableHiding: false,
      enableResizing: false,
      cell: ({ row }: { row: { original: MeasurementRule } }): ReactElement => (
        // The menu renders in a portal, whose clicks still bubble to the row and would open the editor.
        <div className="flex items-center justify-end" onClick={(event) => event.stopPropagation()}>
          <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-filigran-brand-primary" />}>
            <IconActionsItem startIcon={<Icon name="pencil" size={16} />} onClick={() => setEditor({ rule: row.original })}>
              {t`Edit`}
            </IconActionsItem>
            {!row.original.isDefault && (
              <IconActionsItem
                className="text-feedback-error-primary"
                startIcon={<Icon name="trash-2" size={16} className="text-feedback-error-primary" />}
                onClick={() => confirmationDialog.requestConfirmation(row.original.id)}
              >
                {t`Delete`}
              </IconActionsItem>
            )}
          </IconActions>
        </div>
      ),
    } satisfies ColumnDefWithOptionsHeader<MeasurementRule, unknown>] : []),
  ];

  const pendingName = rules?.find((rule) => rule.id === confirmationDialog.pendingId)?.name ?? '';
  const intro = t`A rule attaches the OpenAEV scenarios matching its conditions to a control or layer they measure, or counts one kind of misconfiguration against it, now and at every sync. What a person attaches or detaches by hand always wins.`;

  return (
    <DetailPageLayout title={t`Measurement Rules`}>
      <Text variant="content-compact" className="text-default-secondary">{intro}</Text>
      {hasManageSecurity === false && (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>You can read these rules. Changing them takes the right to manage security.</Trans>
        </Text>
      )}
      <TooltipHintProvider>
        <DataPageLayout
          data={shownRules}
          columns={columns}
          isLoading={isLoading}
          storageKey="measurement-rules"
          search={{ placeholder: t`Search rules...`, texts: (rule) => [rule.name, targetOf(rule)] }}
          filters={[
            {
              id: 'type',
              label: t`Type`,
              allLabel: t`All types`,
              options: [{ value: 'openaev_scenario', label: typeLabel('openaev_scenario') }, { value: 'misconfiguration', label: typeLabel('misconfiguration') }],
              valueOf: (rule) => rule.type,
            },
            {
              id: 'status',
              label: t`Status`,
              allLabel: t`All statuses`,
              options: [{ value: 'enabled', label: t`Enabled` }, { value: 'disabled', label: t`Disabled` }],
              valueOf: (rule) => (rule.enabled ? 'enabled' : 'disabled'),
            },
          ]}
          leftHeaderContent={(
            <FilterPill label={t`Counts against`} valueLabel={controlOptions.find((option) => option.value === countsAgainst)?.label}>
              <FilterPillItem selected={countsAgainst === undefined} onSelect={() => setFilters({ countsAgainst: undefined })}>
                <Trans>All controls</Trans>
              </FilterPillItem>
              {controlOptions.map((option) => (
                <FilterPillItem key={option.value} selected={countsAgainst === option.value} onSelect={() => setFilters({ countsAgainst: option.value })}>
                  {option.label}
                </FilterPillItem>
              ))}
            </FilterPill>
          )}
          callerFilters={{ active: countsAgainst !== undefined, onClearAll: () => setFilters({ countsAgainst: undefined }) }}
          fixedColumnWidths
          initialSorting={[{ id: 'name', desc: false }]}
          onCreate={canEdit ? () => setEditor({ rule: null }) : undefined}
          onClickRow={canEdit ? ({ original }) => setEditor({ rule: original }) : undefined}
          emptyState={<ListEmptyCard title={<Trans>No measurement rules yet</Trans>} body={intro} actions={null} />}
        />
      </TooltipHintProvider>
      {canEdit && <MeasurementRuleDrawer open={editor !== null} rule={editor?.rule ?? null} onClose={() => setEditor(null)} />}
      <DeleteConfirmDialog
        open={confirmationDialog.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            confirmationDialog.cancel();
          }
        }}
        onConfirm={handleDeleteConfirm}
        title={<Trans>Delete the rule “{pendingName}”</Trans>}
        description={<Trans>What this rule attached is detached. What a person attached stays.</Trans>}
      />
    </DetailPageLayout>
  );
};
