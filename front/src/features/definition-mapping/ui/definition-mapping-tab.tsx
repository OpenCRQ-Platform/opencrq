import type { ObservationSource } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { Alert, Button, Chip, Icon } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import { msg, plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { MappingStatus, MappingStatusFilter } from '../definition-mapping-utils';
import { CutText, SectionCard, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { GapIcon } from '../../../components/ui/gap-icon';
import { ListEmptyCard } from '../../../components/ui/list-empty-card';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { edgeFunctionLabel } from '../../controls/capability/ui/function-badge';
import { observationSourceSlug } from '../../finding-detail/observations-utils';
import { MonoChip } from '../../finding-detail/ui/mono-chip';
import { getConnectorNameBySource } from '../../integrations';
import { SourceStack } from '../../integrations/components/source-stack';
import { productName } from '../../xtm/xtm-counterparts';
import { MAPPING_STATUS_FILTERS, mappingStatusOf, reachPercent, replacedSources, ruleOf, statusCounts, techniquesThrough, withStatus } from '../definition-mapping-utils';
import { mappingCauseLabel, mappingChangeLabel, mappingEffectLabel, ruleModeHint, testsFunctionLabel } from '../definition-mapping-vocabulary';

type FindingMapping = inferRouterOutputs<TRPCRouter>['measurementRules']['getFindingMapping'];
export type FindingMappingAddress = inferRouterInputs<TRPCRouter>['measurementRules']['getFindingMapping'];
type Definition = FindingMapping['definitions'][number];
type ControlRow = FindingMapping['controls'][number] & { id: string };
type TechniqueRow = FindingMapping['techniques'][number] & { id: string };
type ChangeRow = FindingMapping['changes'][number];
type Origin = ControlRow['origins'][number];
type ValueRef = { definitionId: string, capabilityId: string, techniqueExternalId: string | null };

const RULES_FROM = '/$tenantId/{-$organizationId}';

const sourceName = (source: ObservationSource): string => {
  if (source === 'manual') {
    return t`Added by hand`;
  }
  if (source === 'unknown') {
    return t`Deleted connector`;
  }
  return source === 'xtm_one' ? productName('xtmone') : getConnectorNameBySource(source) ?? source;
};

const originName = (origin: Origin): string => (origin.kind === 'rule' ? origin.ruleName ?? '' : sourceName(origin.source ?? 'unknown'));

const originsText = (origins: ReadonlyArray<Origin>): string => origins.map(originName).join(', ');

const SourceOrigin: FunctionComponent<{ source: ObservationSource }> = ({ source }) => {
  const slug = observationSourceSlug(source);
  let mark: ReactElement = <Icon name="circle-alert" size={16} className="text-default-secondary" />;
  if (source === 'manual') {
    mark = <GapIcon name="user-round" size={16} className="text-default-secondary" />;
  } else if (slug !== null) {
    mark = <SourceStack sources={[slug]} />;
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      {mark}
      <CutText value={sourceName(source)} />
    </span>
  );
};

const OriginCell: FunctionComponent<{ origins: ReadonlyArray<Origin> }> = ({ origins }) => {
  const [first] = origins;
  if (first === undefined) {
    return <EmptyValue />;
  }
  if (origins.length > 1) {
    const count = origins.length;
    return (
      <TooltipHint hint={originsText(origins)}>
        <span>{t`${count} origins`}</span>
      </TooltipHint>
    );
  }
  if (first.kind === 'source') {
    return <SourceOrigin source={first.source ?? 'unknown'} />;
  }
  const name = first.ruleName ?? '';
  const ruleName = first.ruleId === null
    ? <CutText value={name} />
    : (
      <Link from={RULES_FROM} to="settings/engine/measurement-rules" search={{ rule: first.ruleId }} className="block min-w-0 truncate text-filigran-brand-primary">
        {name}
      </Link>
    );
  return first.ruleMode === null ? ruleName : <TooltipHint hint={ruleModeHint(first.ruleMode)}>{ruleName}</TooltipHint>;
};

/** The origin a change of the log names: the rule or the source behind it, none for a person's own change. */
const changeOrigins = (change: ChangeRow): Array<Origin> => {
  if (change.origin === 'source') {
    return [{ kind: 'source', ruleId: null, ruleName: null, ruleMode: null, source: change.source }];
  }
  return change.ruleName === null ? [] : [{ kind: 'rule', ruleId: change.ruleId, ruleName: change.ruleName, ruleMode: null, source: null }];
};

const statusLabel = (status: MappingStatus): string => {
  switch (status) {
    case 'removed': return t`Removed`;
    case 'replaced': return t`Replaced`;
    case 'applied': return t`Applied`;
  }
};

const StatusCell: FunctionComponent<{ value: { removed: boolean, replaced: boolean } }> = ({ value }) => <Chip label={statusLabel(mappingStatusOf(value))} />;

const filterLabel = (filter: MappingStatusFilter): string => (filter === 'all' ? t`All` : statusLabel(filter));

/** A source's value a replace rule keeps out reads greyed, so the eye skips what does not count. */
const Greyed: FunctionComponent<{ value: { replaced: boolean }, children: ReactNode }> = ({ value, children }) => (
  value.replaced ? <span className="block min-w-0 opacity-60">{children}</span> : children
);

const valueRefKey = (ref: ValueRef): string => `${ref.definitionId}:${ref.capabilityId}:${ref.techniqueExternalId ?? ''}`;

interface RowMenuProps {
  ruleId: string | null,
  removed: boolean,
  /** A technique removed with its control comes back with it, never on its own. */
  canRestore: boolean,
  onRemove: () => void,
  onRestore: () => void,
}

const RowMenu: FunctionComponent<RowMenuProps & { canEdit: boolean }> = ({ ruleId, removed, canRestore, canEdit, onRemove, onRestore }) => {
  const navigate = useNavigate();
  if (!canEdit && ruleId === null) {
    return null;
  }
  return (
    <div className="flex items-center justify-end" onClick={(event) => event.stopPropagation()}>
      <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-filigran-brand-primary" />}>
        {ruleId !== null && (
          <IconActionsItem
            startIcon={<Icon name="external-link" size={16} />}
            onClick={() => void navigate({ from: RULES_FROM, to: 'settings/engine/measurement-rules', search: { rule: ruleId } })}
          >
            {t`Open the rule`}
          </IconActionsItem>
        )}
        {canEdit && !removed && (
          <IconActionsItem className="text-feedback-error-primary" startIcon={<Icon name="trash-2" size={16} className="text-feedback-error-primary" />} onClick={onRemove}>
            {t`Remove from this mapping`}
          </IconActionsItem>
        )}
        {canEdit && removed && canRestore && (
          <IconActionsItem startIcon={<Icon name="rotate-ccw" size={16} />} onClick={onRestore}>
            {t`Restore`}
          </IconActionsItem>
        )}
      </IconActions>
    </div>
  );
};

const expectationColumns = <Row extends { definitionId: string }>(definitions: ReadonlyMap<string, Definition>): Array<ColumnDefWithOptionsHeader<Row, unknown>> => [
  {
    id: 'expectation',
    accessorFn: (row) => definitions.get(row.definitionId)?.name ?? '',
    header: t`Expectation`,
    size: 180,
    cell: ({ row }): ReactElement => <CutText value={definitions.get(row.original.definitionId)?.name ?? ''} />,
  },
  {
    id: 'family',
    accessorFn: (row) => definitions.get(row.definitionId)?.testsFamily ?? '',
    header: t`Defence family`,
    size: 130,
    cell: ({ row }): ReactElement => {
      const family = definitions.get(row.original.definitionId)?.testsFamily ?? null;
      return family === null ? <EmptyValue /> : <span>{family}</span>;
    },
  },
];

const lastAssertedColumn = <Row extends { lastAssertedAt: Date | string, replaced: boolean }>(): ColumnDefWithOptionsHeader<Row, unknown> => ({
  id: 'lastAssertedAt',
  accessorFn: (row) => row.lastAssertedAt,
  header: t`Last asserted`,
  size: 130,
  cell: ({ row }): ReactElement => <Greyed value={row.original}><span>{formatDate(row.original.lastAssertedAt)}</span></Greyed>,
});

interface DefinitionMappingTabProps {
  address: FindingMappingAddress,
  /** A unique technique finding groups one expectation per defence family, listed first and named on each control. */
  groupsExpectations: boolean,
}

export const DefinitionMappingTab: FunctionComponent<DefinitionMappingTabProps> = ({ address, groupsExpectations }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { data: hasManageSecurity } = useQuery(trpc.capabilities.hasManageSecurity.queryOptions());
  const canEdit = hasManageSecurity === true;
  const { data: mapping, isLoading } = useQuery(trpc.measurementRules.getFindingMapping.queryOptions(address));
  const [status, setStatus] = useState<MappingStatusFilter>('all');
  const [pendingRemoval, setPendingRemoval] = useState<{ ref: ValueRef, label: string, techniques: number } | null>(null);

  const remove = useMutation(trpc.measurementRules.removeMappingValue.mutationOptions({ meta: { successMessage: msg`Value removed from this mapping.` } }));
  const restore = useMutation(trpc.measurementRules.restoreMappingValue.mutationOptions({ meta: { successMessage: msg`Value restored.` } }));

  const definitions = new Map((mapping?.definitions ?? []).map((definition) => [definition.id, definition]));
  const controls: Array<ControlRow> = (mapping?.controls ?? []).map((control) => ({ ...control, id: valueRefKey({ ...control, techniqueExternalId: null }) }));
  const techniques: Array<TechniqueRow> = (mapping?.techniques ?? []).map((technique) => ({ ...technique, id: `${valueRefKey(technique)}:${technique.function ?? ''}` }));
  const counts = statusCounts([...controls, ...techniques]);
  const shownControls = withStatus(controls, status);
  const shownTechniques = withStatus(techniques, status);
  const anyLayer = controls.some((control) => control.layerOf !== null);

  const requestRemoval = (ref: ValueRef, label: string) => setPendingRemoval({
    ref,
    label,
    techniques: ref.techniqueExternalId === null ? techniquesThrough(techniques, ref) : 0,
  });

  const controlColumns: Array<ColumnDefWithOptionsHeader<ControlRow, unknown>> = [
    ...(groupsExpectations ? expectationColumns<ControlRow>(definitions) : []),
    {
      id: 'externalId',
      accessorKey: 'externalId',
      header: t`ID`,
      size: 110,
      cell: ({ row }): ReactElement => <Greyed value={row.original}><MonoChip>{row.original.externalId}</MonoChip></Greyed>,
    },
    {
      id: 'name',
      accessorKey: 'name',
      header: groupsExpectations ? t`Control` : t`Control or layer`,
      size: 220,
      cell: ({ row }): ReactElement => <Greyed value={row.original}><CutText value={row.original.name} /></Greyed>,
    },
    ...(anyLayer ? [{
      id: 'layerOf',
      accessorFn: (row: ControlRow) => row.layerOf ?? '',
      header: t`Layer of`,
      size: 90,
      cell: ({ row }: { row: { original: ControlRow } }): ReactElement => (row.original.layerOf === null ? <EmptyValue /> : <span>{row.original.layerOf}</span>),
    } satisfies ColumnDefWithOptionsHeader<ControlRow, unknown>] : []),
    {
      id: 'effect',
      accessorFn: (row) => mappingEffectLabel(row.effect, row.layerOf !== null),
      header: t`Effect`,
      size: 190,
      cell: ({ row }): ReactElement => <Greyed value={row.original}><CutText value={mappingEffectLabel(row.original.effect, row.original.layerOf !== null)} /></Greyed>,
    },
    ...(groupsExpectations ? [] : [{
      id: 'reach',
      accessorFn: (row: ControlRow) => row.reach ?? -1,
      header: t`Reach of a pass`,
      size: 120,
      cell: ({ row }: { row: { original: ControlRow } }): ReactElement => (row.original.reach === null ? <EmptyValue /> : <span>{`${reachPercent(row.original.reach)}%`}</span>),
    } satisfies ColumnDefWithOptionsHeader<ControlRow, unknown>]),
    {
      id: 'origin',
      accessorFn: (row) => originsText(row.origins),
      header: t`Origin`,
      size: 200,
      cell: ({ row }): ReactElement => <Greyed value={row.original}><OriginCell origins={row.original.origins} /></Greyed>,
    },
    lastAssertedColumn<ControlRow>(),
    {
      id: 'status',
      accessorFn: (row) => statusLabel(mappingStatusOf(row)),
      header: t`Status`,
      size: 110,
      cell: ({ row }): ReactElement => <StatusCell value={row.original} />,
    },
    {
      id: 'actions',
      header: '',
      size: 56,
      enableHiding: false,
      enableResizing: false,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <RowMenu
          canEdit={canEdit}
          ruleId={ruleOf(row.original.origins)}
          removed={row.original.removed || row.original.replaced}
          canRestore={!row.original.replaced}
          onRemove={() => requestRemoval({ ...row.original, techniqueExternalId: null }, row.original.externalId)}
          onRestore={() => restore.mutate({ definitionId: row.original.definitionId, capabilityId: row.original.capabilityId, techniqueExternalId: null })}
        />
      ),
    },
  ];

  const techniqueColumns: Array<ColumnDefWithOptionsHeader<TechniqueRow, unknown>> = [
    ...(groupsExpectations ? expectationColumns<TechniqueRow>(definitions) : []),
    {
      id: 'techniqueExternalId',
      accessorKey: 'techniqueExternalId',
      header: t`ID`,
      size: 110,
      cell: ({ row }): ReactElement => <Greyed value={row.original}><MonoChip>{row.original.techniqueExternalId}</MonoChip></Greyed>,
    },
    {
      id: 'name',
      accessorFn: (row) => row.name ?? '',
      header: t`Technique`,
      size: 200,
      cell: ({ row }): ReactElement => (row.original.name === null ? <EmptyValue /> : <Greyed value={row.original}><CutText value={row.original.name} /></Greyed>),
    },
    {
      id: 'tactics',
      accessorFn: (row) => row.tactics.join(', '),
      header: t`Tactics`,
      size: 180,
      cell: ({ row }): ReactElement => (row.original.tactics.length === 0 ? <EmptyValue /> : <CutText value={row.original.tactics.join(', ')} />),
    },
    {
      id: 'function',
      accessorFn: (row) => (row.function === null ? '' : edgeFunctionLabel(row.function)),
      header: t`Function`,
      size: 180,
      cell: ({ row }): ReactElement => (row.original.function === null ? <EmptyValue /> : <CutText value={edgeFunctionLabel(row.original.function)} />),
    },
    {
      id: 'through',
      accessorKey: 'throughExternalId',
      header: t`Through`,
      size: 100,
      cell: ({ row }): ReactElement => <Greyed value={row.original}><span>{row.original.throughExternalId}</span></Greyed>,
    },
    {
      id: 'origin',
      accessorFn: (row) => originsText(row.origins),
      header: t`Origin`,
      size: 200,
      cell: ({ row }): ReactElement => <Greyed value={row.original}><OriginCell origins={row.original.origins} /></Greyed>,
    },
    lastAssertedColumn<TechniqueRow>(),
    {
      id: 'status',
      accessorFn: (row) => statusLabel(mappingStatusOf(row)),
      header: t`Status`,
      size: 110,
      cell: ({ row }): ReactElement => <StatusCell value={row.original} />,
    },
    {
      id: 'actions',
      header: '',
      size: 56,
      enableHiding: false,
      enableResizing: false,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <RowMenu
          canEdit={canEdit}
          ruleId={ruleOf(row.original.origins)}
          removed={row.original.removed || row.original.replaced}
          canRestore={!row.original.removedWithControl && !row.original.replaced}
          onRemove={() => requestRemoval(row.original, row.original.techniqueExternalId)}
          onRestore={() => restore.mutate({ definitionId: row.original.definitionId, capabilityId: row.original.capabilityId, techniqueExternalId: row.original.techniqueExternalId })}
        />
      ),
    },
  ];

  const changeColumns: Array<ColumnDefWithOptionsHeader<ChangeRow, unknown>> = [
    {
      id: 'createdAt',
      accessorFn: (row) => row.createdAt,
      header: t`Date`,
      size: 130,
      cell: ({ row }): ReactElement => <span>{formatDate(row.original.createdAt)}</span>,
    },
    {
      id: 'change',
      accessorFn: (row) => mappingChangeLabel(row.change),
      header: t`Change`,
      size: 110,
      cell: ({ row }): ReactElement => <span>{mappingChangeLabel(row.original.change)}</span>,
    },
    {
      id: 'capability',
      accessorKey: 'capabilityExternalId',
      header: t`Control or layer`,
      size: 140,
      cell: ({ row }): ReactElement => <span>{row.original.capabilityExternalId}</span>,
    },
    {
      id: 'technique',
      accessorFn: (row) => row.techniqueExternalId ?? '',
      header: t`Technique`,
      size: 110,
      cell: ({ row }): ReactElement => (row.original.techniqueExternalId === null ? <EmptyValue /> : <span>{row.original.techniqueExternalId}</span>),
    },
    {
      id: 'cause',
      accessorFn: (row) => mappingCauseLabel(row.cause),
      header: t`Cause`,
      size: 220,
      cell: ({ row }): ReactElement => <CutText value={mappingCauseLabel(row.original.cause)} />,
    },
    {
      id: 'origin',
      accessorFn: (row) => originsText(changeOrigins(row)),
      header: t`Origin`,
      size: 200,
      cell: ({ row }): ReactElement => <OriginCell origins={changeOrigins(row.original)} />,
    },
    {
      id: 'by',
      accessorFn: (row) => row.userName ?? '',
      header: t`By`,
      size: 140,
      cell: ({ row }): ReactElement => <CutText value={row.original.userName ?? t`System`} />,
    },
  ];

  const [firstDefinition] = mapping?.definitions ?? [];
  const unmapped = mapping !== undefined && controls.length === 0 && techniques.length === 0;
  const pending = pendingRemoval;
  const pendingCount = pending?.techniques ?? 0;
  const pendingLabel = pending?.label ?? '';
  const replacingRules = mapping?.replacedBy ?? [];
  const listFormat = new Intl.ListFormat(i18n.locale || 'en', { type: 'conjunction' });
  const replacingNames = listFormat.format(replacingRules.map((rule) => rule.ruleName));
  const replacedNames = listFormat.format(replacedSources([...controls, ...techniques]).map(sourceName));

  return (
    <TooltipHintProvider>
      <div className="flex flex-col gap-6">
        {groupsExpectations && (
          <SectionCard title={t`What it tests`}>
            <DataPageLayout
              data={mapping?.definitions ?? []}
              isLoading={isLoading}
              storageKey="definition-mapping.expectations"
              columns={[
                { id: 'name', accessorKey: 'name', header: t`Expectation`, size: 200, cell: ({ row }): ReactElement => <CutText value={row.original.name} /> },
                {
                  id: 'technique',
                  accessorFn: (row) => (row.testsTechniques ?? []).join(', '),
                  header: t`Technique`,
                  size: 120,
                  cell: ({ row }): ReactElement => <span>{(row.original.testsTechniques ?? []).join(', ')}</span>,
                },
                {
                  id: 'function',
                  accessorFn: (row) => (row.testsFunction === null ? '' : testsFunctionLabel(row.testsFunction)),
                  header: t`Function`,
                  size: 110,
                  cell: ({ row }): ReactElement => (row.original.testsFunction === null ? <EmptyValue /> : <span>{testsFunctionLabel(row.original.testsFunction)}</span>),
                },
                {
                  id: 'family',
                  accessorFn: (row) => row.testsFamily ?? '',
                  header: t`Defence family`,
                  size: 140,
                  cell: ({ row }): ReactElement => (row.original.testsFamily === null ? <EmptyValue /> : <span>{row.original.testsFamily}</span>),
                },
                { id: 'assets', accessorKey: 'assets', header: t`Assets`, size: 90, cell: ({ row }): ReactElement => <span>{row.original.assets}</span> },
              ]}
            />
          </SectionCard>
        )}

        {replacingRules.length > 0 && (
          <Alert
            severity="warning"
            title={replacedNames === ''
              ? plural(replacingRules.length, {
                one: `A rule in Replace mode targets this finding, ${replacingNames}: what its sources say about it no longer counts.`,
                other: `Rules in Replace mode target this finding, ${replacingNames}: what its sources say about it no longer counts.`,
              })
              : plural(replacingRules.length, {
                one: `A rule in Replace mode targets this finding, ${replacingNames}: what ${replacedNames} says about it no longer counts.`,
                other: `Rules in Replace mode target this finding, ${replacingNames}: what ${replacedNames} says about it no longer counts.`,
              })}
          />
        )}

        {unmapped
          ? (
            <ListEmptyCard
              title={<Trans>Not mapped</Trans>}
              body={t`No rule and no source says what this finding touches: it lowers no control and opens no technique.`}
              actions={canEdit && firstDefinition !== undefined
                ? (
                  <Button
                    onClick={() => void navigate({
                      from: RULES_FROM,
                      to: 'settings/engine/measurement-rules',
                      search: { newKind: firstDefinition.kind, newCode: firstDefinition.code ?? undefined, newName: firstDefinition.name },
                    })}
                  >
                    {t`Create a mapping rule`}
                  </Button>
                )
                : null}
            />
          )
          : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <FilterPill label={t`Status`} valueLabel={status === 'all' ? undefined : `${filterLabel(status)} (${counts[status]})`}>
                  {MAPPING_STATUS_FILTERS.map((filter) => (
                    <FilterPillItem key={filter} selected={status === filter} onSelect={() => setStatus(filter)}>
                      {`${filterLabel(filter)} (${counts[filter]})`}
                    </FilterPillItem>
                  ))}
                </FilterPill>
                <Link from={RULES_FROM} to="settings/engine/measurement-rules" className="text-filigran-brand-primary">
                  <Trans>Open the mapping rules</Trans>
                </Link>
              </div>
              {(shownControls.length > 0 || isLoading) && (
                <SectionCard title={groupsExpectations ? t`Controls` : t`Controls and layers`}>
                  <DataPageLayout
                    data={shownControls}
                    columns={controlColumns}
                    isLoading={isLoading}
                    storageKey={groupsExpectations ? 'definition-mapping.technique-controls' : 'definition-mapping.controls'}
                    initialSorting={[{ id: 'externalId', desc: false }]}
                  />
                </SectionCard>
              )}
              {shownTechniques.length > 0 && (
                <SectionCard title={t`Techniques a failure opens`}>
                  <DataPageLayout
                    data={shownTechniques}
                    columns={techniqueColumns}
                    storageKey="definition-mapping.techniques"
                    initialSorting={[{ id: 'techniqueExternalId', desc: false }]}
                  />
                </SectionCard>
              )}
            </>
          )}

        {(mapping?.changes.length ?? 0) > 0 && (
          <SectionCard title={t`Mapping changes`}>
            <DataPageLayout
              data={mapping?.changes ?? []}
              columns={changeColumns}
              storageKey="definition-mapping.changes"
              initialPageSize={10}
              initialSorting={[{ id: 'createdAt', desc: true }]}
            />
          </SectionCard>
        )}
      </div>
      <DeleteConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingRemoval(null);
          }
        }}
        onConfirm={() => {
          if (pending !== null) {
            remove.mutate(pending.ref);
          }
          setPendingRemoval(null);
        }}
        title={<Trans>Remove {pendingLabel} from this mapping?</Trans>}
        description={pendingCount > 0
          ? plural(pendingCount, {
            one: 'The # technique opened through it is removed too. The removal holds after every sync and every rule change, until someone restores it.',
            other: 'The # techniques opened through it are removed too. The removal holds after every sync and every rule change, until someone restores it.',
          })
          : t`The removal holds after every sync and every rule change, until someone restores it.`}
        submitButtonText={<Trans>Remove</Trans>}
      />
    </TooltipHintProvider>
  );
};
