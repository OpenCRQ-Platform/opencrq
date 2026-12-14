import { FINDING_DEFINITION_KIND_VALUES, MAPPING_RULE_MODES, MEASUREMENT_RULE_NAME_MAX_LENGTH } from '@app/module/client';
import { Chip, Icon, Switch, Text } from '@filigran/design-system';
import { msg, plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { MeasurementRule, MeasurementRulePrefill, RuleConditionColumn } from '../measurement-rules-utils';
import { CutText, DetailPageLayout, SectionCard, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { DebouncedSearchField } from '../../../components/shared/debounced-search-field';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { DataPageToolbar } from '../../../components/ui/data-page-toolbar';
import { FilterClearAll, FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { ListEmptyCard } from '../../../components/ui/list-empty-card';
import { useConfirmationDialog, useUrlListFilters } from '../../../hooks';
import { useToast, useTRPC } from '../../../lib';
import { definitionKindLabel, testsFunctionLabel } from '../../definition-mapping/definition-mapping-vocabulary';
import { measurementRulesListSearchSchema } from '../measurement-rules-list-search';
import {
  ANY_SOURCE,
  countsAgainstOptions,
  filterRules,
  findRule,
  heldConditionColumns,
  ruleSourceValue,
  textConditionDisplay,
} from '../measurement-rules-utils';
import { ruleTimeoutMessage } from '../measurement-rule-refusals';
import { MeasurementRuleDrawer } from './measurement-rule-drawer';
import { modeLabel } from './measurement-rule-mode';
import { MEASUREMENT_RULE_COLUMN_SIZES } from './measurement-rules-table-columns';
import { RuleSourceMark, ruleSourceName } from './rule-source-mark';

type Editor = { rule: MeasurementRule | null } | null;

const Any: FunctionComponent = () => <span className="text-default-secondary">{t`Any`}</span>;

const conditionHeader = (column: RuleConditionColumn): string => {
  switch (column) {
    case 'source':
      return t`Source`;
    case 'subSource':
      return t`Sub-source`;
    case 'kind':
      return t`Type`;
    case 'code':
      return t`Code`;
    case 'name':
      return t`Finding name`;
    case 'testsFamily':
      return t`Family tested`;
    case 'testsFunction':
      return t`Function tested`;
  }
};

interface RulesTableProps {
  rules: Array<MeasurementRule>,
  isLoading: boolean,
  storageKey: string,
  canEdit: boolean,
  familyName: (key: string) => string,
  setEnabled: (rule: MeasurementRule, enabled: boolean) => void,
  enabling: boolean,
  onOpen: (rule: MeasurementRule) => void,
  onDelete: (rule: MeasurementRule) => void,
  emptyState: ReactNode,
}

/** One card's rules: a condition column only where one of its rules holds the condition. */
const RulesTable: FunctionComponent<RulesTableProps> = ({ rules, isLoading, storageKey, canEdit, familyName, setEnabled, enabling, onOpen, onDelete, emptyState }) => {
  const conditionText = (rule: MeasurementRule, column: RuleConditionColumn): string | null => {
    const { condition } = rule;
    switch (column) {
      case 'source':
        return condition.source === null ? null : ruleSourceName(condition.source);
      case 'kind':
        return condition.kind === null ? null : definitionKindLabel(condition.kind);
      case 'code':
      case 'name': {
        const text = condition[column];
        return text === null ? null : textConditionDisplay(text);
      }
      case 'testsFamily':
        return condition.testsFamily === null ? null : familyName(condition.testsFamily);
      case 'testsFunction':
        return condition.testsFunction === null ? null : testsFunctionLabel(condition.testsFunction);
      case 'subSource':
        return condition.subSource;
    }
  };

  const columns: Array<ColumnDefWithOptionsHeader<MeasurementRule, unknown>> = [
    {
      id: 'name',
      accessorKey: 'name',
      header: t`Rule`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.name,
      cell: ({ row }): ReactElement => (
        <span className="flex min-w-0 items-center gap-2">
          {row.original.isDefault && (
            <TooltipHint hint={t`Built-in rule`}>
              <Icon name="lock" size={16} className="shrink-0 text-default-secondary" aria-label={t`Built-in rule`} />
            </TooltipHint>
          )}
          <CutText value={row.original.name} className="font-medium" />
        </span>
      ),
    },
    ...heldConditionColumns(rules).map((column): ColumnDefWithOptionsHeader<MeasurementRule, unknown> => ({
      id: column,
      accessorFn: (rule) => conditionText(rule, column) ?? '',
      header: conditionHeader(column),
      size: column === 'code' || column === 'name' ? MEASUREMENT_RULE_COLUMN_SIZES.text : MEASUREMENT_RULE_COLUMN_SIZES.condition,
      cell: ({ row }): ReactElement => {
        const { source } = row.original.condition;
        if (column === 'source' && source !== null) {
          return <RuleSourceMark source={source} />;
        }
        const text = conditionText(row.original, column);
        return text === null ? <Any /> : <CutText value={text} />;
      },
    })),
    {
      id: 'mode',
      accessorFn: (rule) => modeLabel(rule.mode),
      header: t`Mode`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.mode,
      cell: ({ row }): ReactElement => <span>{modeLabel(row.original.mode)}</span>,
    },
    {
      id: 'controls',
      accessorFn: (rule) => rule.controls.map((control) => control.capabilityExternalId).join(' '),
      enableSorting: false,
      header: t`Controls`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.controls,
      cell: ({ row }): ReactElement => (
        <span className="flex min-w-0 flex-wrap gap-1">
          {row.original.controls.map((control) => <Chip key={control.capabilityId} label={control.capabilityExternalId} />)}
        </span>
      ),
    },
    {
      id: 'matchCount',
      accessorKey: 'matchCount',
      header: t`Findings`,
      size: MEASUREMENT_RULE_COLUMN_SIZES.matchCount,
      cell: ({ row }): ReactElement => (
        <TooltipHint hint={row.original.matchCount === null ? t`Counting took too long: open the rule to preview what it matches` : t`Open findings filed under a definition it maps`}>
          <span className="tabular-nums">{row.original.matchCount ?? t`Not counted`}</span>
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
              disabled={!canEdit || enabling}
              onCheckedChange={(enabled) => setEnabled(row.original, enabled)}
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
            <IconActionsItem startIcon={<Icon name="pencil" size={16} />} onClick={() => onOpen(row.original)}>
              {t`Edit`}
            </IconActionsItem>
            {!row.original.isDefault && (
              <IconActionsItem
                className="text-feedback-error-primary"
                startIcon={<Icon name="trash-2" size={16} className="text-feedback-error-primary" />}
                onClick={() => onDelete(row.original)}
              >
                {t`Delete`}
              </IconActionsItem>
            )}
          </IconActions>
        </div>
      ),
    } satisfies ColumnDefWithOptionsHeader<MeasurementRule, unknown>] : []),
  ];

  return (
    <DataPageLayout
      data={rules}
      columns={columns}
      isLoading={isLoading}
      storageKey={storageKey}
      hideToolbar
      initialSorting={[{ id: 'name', desc: false }]}
      onClickRow={canEdit ? ({ original }) => onOpen(original) : undefined}
      emptyState={emptyState}
    />
  );
};

/** Read by every member, while only a holder of the right to manage security creates, edits, enables or deletes a rule. */
export const MeasurementRulesDataTable: FunctionComponent = () => {
  const trpc = useTRPC();
  const { data: hasManageSecurity } = useQuery(trpc.capabilities.hasManageSecurity.queryOptions());
  const canEdit = hasManageSecurity === true;
  const { data: rules, isLoading } = useQuery(trpc.measurementRules.listMeasurementRules.queryOptions());
  const { data: options } = useQuery(trpc.measurementRules.getMeasurementRuleOptions.queryOptions());
  const [editor, setEditor] = useState<Editor>(null);
  const confirmationDialog = useConfirmationDialog();
  const { toast } = useToast();
  const onRuleError = (error: { message: string, data?: { reason?: string | null } | null }) =>
    toast({ title: t`Error`, description: ruleTimeoutMessage(error.data?.reason) ?? error.message, variant: 'destructive' });

  const deleteRules = useMutation(trpc.measurementRules.deleteMeasurementRules.mutationOptions({
    meta: { successMessage: msg`Rule deleted.`, skipErrorToast: true },
    onError: onRuleError,
  }));
  const setEnabled = useMutation(trpc.measurementRules.setMeasurementRuleEnabled.mutationOptions({
    meta: { successMessage: msg`Rule updated.`, skipErrorToast: true },
    onError: onRuleError,
  }));

  const { filters, setFilters } = useUrlListFilters(measurementRulesListSearchSchema);
  // A finding's mapping opens a rule, or asks for a new one on its unique finding, through the address.
  const linkedRule = filters.rule === undefined || rules === undefined ? undefined : findRule(rules, filters.rule);
  const prefill: MeasurementRulePrefill | undefined = filters.newKind !== undefined
    ? { kind: filters.newKind, code: filters.newCode ?? null, name: filters.newName ?? filters.newCode ?? '' }
    : undefined;
  const drawerEditor: Editor = editor ?? (linkedRule !== undefined && canEdit ? { rule: linkedRule } : null) ?? (prefill !== undefined && canEdit ? { rule: null } : null);
  const closeDrawer = () => {
    setEditor(null);
    if (filters.rule !== undefined || prefill !== undefined) {
      setFilters({ rule: undefined, newKind: undefined, newCode: undefined, newName: undefined });
    }
  };

  const allTargets = options?.targets ?? [];
  const families = new Map((options?.families ?? []).map((family) => [family.platformTypeKey, family.name]));
  const familyName = (key: string) => families.get(key) ?? key;
  const allRules = rules ?? [];
  const { countsAgainst } = filters;
  // A control no rule counts against yet is still a choice: the list then says nothing counts against it.
  const ruleControls = allRules.flatMap((rule) => rule.controls);
  const controlOptions = countsAgainstOptions([...ruleControls, ...(countsAgainst === undefined ? [] : [{ capabilityId: countsAgainst }])], allTargets);
  const sourceValues = [...new Set([...allRules.map(ruleSourceValue), ...(filters.source === undefined ? [] : [filters.source])])].sort();
  const sourceLabel = (value: string) => (value === ANY_SOURCE ? t`Any source` : ruleSourceName(value));
  const shownRules = filterRules(allRules, filters, allTargets);
  const yourRules = shownRules.filter((rule) => !rule.isDefault);
  const builtInRules = shownRules.filter((rule) => rule.isDefault);
  const activeFilters = [filters.search, filters.source, filters.type, filters.mode, filters.status, countsAgainst]
    .filter((value) => value !== undefined && value !== '').length;
  const clearFilters = () => setFilters({ search: undefined, source: undefined, type: undefined, mode: undefined, status: undefined, countsAgainst: undefined });

  const handleDeleteConfirm = () => {
    const id = confirmationDialog.confirm();
    if (id) {
      deleteRules.mutate([id]);
    }
  };

  const pendingName = allRules.find((rule) => rule.id === confirmationDialog.pendingId)?.name ?? '';
  const intro = t`A rule says what the findings it targets touch: the controls and layers they lower or measure, and the techniques they open.`;
  const tableProps = {
    isLoading,
    canEdit,
    familyName,
    setEnabled: (rule: MeasurementRule, enabled: boolean) => setEnabled.mutate({ id: rule.id, enabled }),
    enabling: setEnabled.isPending,
    onOpen: (rule: MeasurementRule) => setEditor({ rule }),
    onDelete: (rule: MeasurementRule) => confirmationDialog.requestConfirmation(rule.id),
  };
  const noMatch = <Text variant="content-compact" className="text-default-secondary"><Trans>No rule matches these filters.</Trans></Text>;
  const statusLabel = filters.status === 'enabled' ? t`Enabled` : t`Disabled`;

  return (
    <DetailPageLayout title={t`Mapping rules`}>
      <Text variant="content-compact" className="text-default-secondary">{intro}</Text>
      {hasManageSecurity === false && (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>You can read these rules. Changing them takes the right to manage security.</Trans>
        </Text>
      )}
      <TooltipHintProvider>
        <DataPageToolbar
          leftHeaderContent={(
            <>
              <DebouncedSearchField
                placeholder={t`Search rules...`}
                value={filters.search ?? ''}
                onCommit={(committed) => setFilters({ search: committed === '' ? undefined : committed })}
                clearLabel={t`Clear search`}
                maxLength={MEASUREMENT_RULE_NAME_MAX_LENGTH}
                className="w-56"
              />
              <FilterPill label={t`Source`} valueLabel={filters.source === undefined ? undefined : sourceLabel(filters.source)}>
                <FilterPillItem selected={filters.source === undefined} onSelect={() => setFilters({ source: undefined })}><Trans>All sources</Trans></FilterPillItem>
                {sourceValues.map((value) => (
                  <FilterPillItem key={value} selected={filters.source === value} onSelect={() => setFilters({ source: value })}>{sourceLabel(value)}</FilterPillItem>
                ))}
              </FilterPill>
              <FilterPill label={t`Type`} valueLabel={filters.type === undefined ? undefined : definitionKindLabel(filters.type)}>
                <FilterPillItem selected={filters.type === undefined} onSelect={() => setFilters({ type: undefined })}><Trans>All types</Trans></FilterPillItem>
                {FINDING_DEFINITION_KIND_VALUES.map((value) => (
                  <FilterPillItem key={value} selected={filters.type === value} onSelect={() => setFilters({ type: value })}>{definitionKindLabel(value)}</FilterPillItem>
                ))}
              </FilterPill>
              <FilterPill label={t`Mode`} valueLabel={filters.mode === undefined ? undefined : modeLabel(filters.mode)}>
                <FilterPillItem selected={filters.mode === undefined} onSelect={() => setFilters({ mode: undefined })}><Trans>All modes</Trans></FilterPillItem>
                {MAPPING_RULE_MODES.map((value) => (
                  <FilterPillItem key={value} selected={filters.mode === value} onSelect={() => setFilters({ mode: value })}>{modeLabel(value)}</FilterPillItem>
                ))}
              </FilterPill>
              <FilterPill label={t`Counts against`} valueLabel={controlOptions.find((option) => option.value === countsAgainst)?.label}>
                <FilterPillItem selected={countsAgainst === undefined} onSelect={() => setFilters({ countsAgainst: undefined })}><Trans>All controls</Trans></FilterPillItem>
                {controlOptions.map((option) => (
                  <FilterPillItem key={option.value} selected={countsAgainst === option.value} onSelect={() => setFilters({ countsAgainst: option.value })}>{option.label}</FilterPillItem>
                ))}
              </FilterPill>
              <FilterPill label={t`Status`} valueLabel={filters.status === undefined ? undefined : statusLabel}>
                <FilterPillItem selected={filters.status === undefined} onSelect={() => setFilters({ status: undefined })}><Trans>All statuses</Trans></FilterPillItem>
                <FilterPillItem selected={filters.status === 'enabled'} onSelect={() => setFilters({ status: 'enabled' })}><Trans>Enabled</Trans></FilterPillItem>
                <FilterPillItem selected={filters.status === 'disabled'} onSelect={() => setFilters({ status: 'disabled' })}><Trans>Disabled</Trans></FilterPillItem>
              </FilterPill>
              <FilterClearAll count={activeFilters} onClearAll={clearFilters} />
            </>
          )}
          onCreate={canEdit ? () => setEditor({ rule: null }) : undefined}
        />
        <SectionCard
          titleVariant="heading"
          title={t`Your rules`}
          titleAdornment={<Text variant="content-compact" className="text-default-secondary">{plural(yourRules.length, { one: '# rule', other: '# rules' })}</Text>}
        >
          <RulesTable
            {...tableProps}
            rules={yourRules}
            storageKey="measurement-rules-own"
            emptyState={activeFilters > 0 ? noMatch : <ListEmptyCard title={<Trans>No mapping rules yet</Trans>} body={intro} actions={null} />}
          />
        </SectionCard>
        <SectionCard
          titleVariant="heading"
          title={t`Built-in rules`}
          titleAdornment={(
            <Text variant="content-compact" className="text-default-secondary">
              {plural(builtInRules.length, {
                one: '# rule, shipped with every tenant: only its techniques and whether it is enabled can change',
                other: '# rules, shipped with every tenant: only their techniques and whether they are enabled can change',
              })}
            </Text>
          )}
        >
          <RulesTable {...tableProps} rules={builtInRules} storageKey="measurement-rules-built-in" emptyState={noMatch} />
        </SectionCard>
      </TooltipHintProvider>
      {canEdit && <MeasurementRuleDrawer open={drawerEditor !== null} rule={drawerEditor?.rule ?? null} prefill={editor === null ? prefill : undefined} onClose={closeDrawer} />}
      <DeleteConfirmDialog
        open={confirmationDialog.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            confirmationDialog.cancel();
          }
        }}
        onConfirm={handleDeleteConfirm}
        title={<Trans>Delete the rule “{pendingName}”</Trans>}
        description={<Trans>The definitions it maps stop touching its control or layer, each change logged on their mapping.</Trans>}
      />
    </DetailPageLayout>
  );
};
