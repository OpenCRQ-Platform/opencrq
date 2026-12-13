import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useParams } from '@tanstack/react-router';
import { CONTROL_RESULTS } from '@app/module/client';
import type { AssetCategory, ControlResult } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Chip, Icon, Text } from '@filigran/design-system';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ProtectedByFilter, ProtectingControl, ProtectingControlRow } from '../protected-by-utils';
import { ControlIdPill, CutText, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { getAssetCategoryLabel } from '../../../utils';
import { productName } from '../../xtm/xtm-counterparts';
import { getConnectorNameBySource } from '../../integrations/components/connectors-list';
import { matchesProtectedByFilter, resultCounts, sourceCounts, splitProtectingControls } from '../protected-by-utils';
import { supportingAssetProtectedByListSearchSchema } from '../supporting-asset-protected-by-list-search';
import { controlResultLabel, CountCell, DateCell, EffectivenessCell, ResultCell, SourcesCell, TallyCell } from './protecting-control-cells';
import { ProtectingControlDrawer } from './protecting-control-drawer';

const HintedHeader: FunctionComponent<{ label: string, hint: string }> = ({ label, hint }) => (
  <TooltipHint hint={hint}>
    <span className="inline-flex items-center gap-1">
      {label}
      <Icon name="info" size={16} className="text-default-secondary" />
    </span>
  </TooltipHint>
);

const protectingControlColumns = (): Array<ColumnDefWithOptionsHeader<ProtectingControlRow, unknown>> => [
  {
    id: 'externalId',
    accessorKey: 'externalId',
    header: t`ID`,
    size: 100,
    cell: ({ row }) => <ControlIdPill externalId={row.original.externalId} />,
  },
  {
    id: 'name',
    accessorKey: 'name',
    header: t`Control`,
    size: 300,
    cell: ({ row }) => <CutText value={row.original.name} className="font-medium" />,
  },
  {
    id: 'effectiveness',
    header: t`Effectiveness`,
    size: 150,
    cell: ({ row }) => <EffectivenessCell control={row.original} />,
  },
  {
    id: 'result',
    header: t`Result`,
    size: 110,
    cell: ({ row }) => <ResultCell result={row.original.result} />,
  },
  {
    id: 'prevented',
    header: () => <HintedHeader label={t`Prevented`} hint={t`Expectations that test a defence by prevention, held of total: the attacks a simulation ran against it.`} />,
    optionsHeader: () => t`Prevented`,
    size: 100,
    cell: ({ row }) => <TallyCell tally={row.original.testedHere?.prevention ?? null} />,
  },
  {
    id: 'detected',
    header: () => <HintedHeader label={t`Detected`} hint={t`Expectations that test a defence by detection, held of total: the attacks a simulation ran against it.`} />,
    optionsHeader: () => t`Detected`,
    size: 100,
    cell: ({ row }) => <TallyCell tally={row.original.testedHere?.detection ?? null} />,
  },
  {
    id: 'compliant',
    header: () => <HintedHeader label={t`Compliant`} hint={t`Expectations that test no defence, held of total: the post-quantum TLS checks, for one.`} />,
    optionsHeader: () => t`Compliant`,
    size: 100,
    cell: ({ row }) => <TallyCell tally={row.original.compliance} />,
  },
  {
    id: 'defects',
    header: () => <HintedHeader label={t`Defects`} hint={t`Applicable misconfigurations a rule counts against the control: no run ever reports one passed.`} />,
    optionsHeader: () => t`Defects`,
    size: 90,
    cell: ({ row }) => <CountCell count={row.original.defectCount === 0 ? null : row.original.defectCount} warns />,
  },
  {
    id: 'lastResultAt',
    header: t`Last result`,
    size: 130,
    cell: ({ row }) => <DateCell at={row.original.lastResultAt} />,
  },
  {
    id: 'sources',
    header: t`Sources`,
    size: 100,
    cell: ({ row }) => <SourcesCell sources={row.original.sources} />,
  },
];

const sourceName = (source: string): string =>
  (source === 'xtmone' ? productName('xtmone') : getConnectorNameBySource(source) ?? source);

const FilterChips: FunctionComponent<{
  controls: ReadonlyArray<ProtectingControl>,
  filter: ProtectedByFilter,
  onChange: (filter: ProtectedByFilter) => void,
}> = ({ controls, filter, onChange }) => {
  const counts = resultCounts(controls);
  const sources = sourceCounts(controls);
  const resultChip = (result: ControlResult | undefined, label: string, count: number) => (
    <Chip
      key={result ?? 'all'}
      label={`${label} ${count}`}
      severity={filter.result === result ? 'info' : 'neutral'}
      aria-pressed={filter.result === result}
      onClick={() => onChange({ ...filter, result })}
    />
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      {resultChip(undefined, t`All`, controls.length)}
      {CONTROL_RESULTS.map((result) => resultChip(result, controlResultLabel(result), counts[result]))}
      {sources.length > 0 && <span aria-hidden className="h-5 w-px bg-[var(--border-elevation-subtle-soft)]" />}
      {sources.map(({ source, count }) => {
        const selected = filter.source === source;
        return (
          <Chip
            key={source}
            label={`${sourceName(source)} ${count}`}
            severity={selected ? 'info' : 'neutral'}
            aria-pressed={selected}
            onClick={() => onChange({ ...filter, source: selected ? undefined : source })}
          />
        );
      })}
    </div>
  );
};

interface SupportingAssetProtectedByProps {
  tenantId: string,
  supportingAssetId: string,
  supportingAssetName: string,
  categoryId: AssetCategory,
}

export const SupportingAssetProtectedBy: FunctionComponent<SupportingAssetProtectedByProps> = ({
  tenantId,
  supportingAssetId,
  supportingAssetName,
  categoryId,
}) => {
  const trpc = useTRPC();
  const { organizationId } = useParams({ strict: false });
  const { filters, setFilters } = useUrlListFilters(supportingAssetProtectedByListSearchSchema);
  const [openControlId, setOpenControlId] = useState<string | null>(null);
  const { data, isLoading } = useQuery(trpc.supportingAssets.getProtectingControls.queryOptions({
    supportingAssetId,
    organizationId: organizationId ?? null,
  }));
  const { data: organizations } = useQuery(trpc.organizations.getOrganizations.queryOptions());

  if (data?.inScope === false) {
    const scopeName = organizations?.find((organization) => organization.id === organizationId)?.name ?? '';
    return (
      <p className="text-default-secondary">
        <Trans>{supportingAssetName} is not part of the risk scope {scopeName}.</Trans>
      </p>
    );
  }

  const controls = data?.controls ?? [];
  // A link naming a connector no control reads any more opens the whole list rather than an empty one.
  const filter: ProtectedByFilter = {
    result: filters.result,
    source: controls.some((control) => filters.source !== undefined && control.sources.includes(filters.source)) ? filters.source : undefined,
  };
  const { protecting, testedOutside } = splitProtectingControls(controls.filter((control) => matchesProtectedByFilter(control, filter)));
  const openControl = controls.find((control) => control.capabilityId === openControlId) ?? null;
  const category = getAssetCategoryLabel(categoryId);
  const columns = protectingControlColumns();

  return (
    <TooltipHintProvider>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <FilterChips controls={controls} filter={filter} onChange={(next) => setFilters({ result: next.result, source: next.source })} />
          <DataPageLayout
            data={protecting}
            columns={columns}
            storageKey="supporting-asset-protected-by"
            isLoading={isLoading}
            enableSorting={false}
            fixedColumnWidths
            onClickRow={({ original }) => setOpenControlId(original.capabilityId)}
          />
        </div>
        {testedOutside.length > 0 && (
          <div className="flex flex-col gap-2">
            <Text as="span" variant="content-compact" className="uppercase text-default-secondary">
              <Trans>Tested on this asset, outside the {category} category</Trans>
            </Text>
            <DataPageLayout
              data={testedOutside}
              columns={columns}
              storageKey="supporting-asset-protected-by-outside"
              enableSorting={false}
              hideToolbar
              fixedColumnWidths
              onClickRow={({ original }) => setOpenControlId(original.capabilityId)}
            />
          </div>
        )}
        <ProtectingControlDrawer
          control={openControl}
          tenantId={tenantId}
          supportingAssetId={supportingAssetId}
          scopeSelected={organizationId !== undefined}
          onClose={() => setOpenControlId(null)}
        />
      </div>
    </TooltipHintProvider>
  );
};
