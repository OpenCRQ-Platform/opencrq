import type { MappingRuleMode } from '@app/module/client';
import { MAPPING_RULE_TEXT_MAX_LENGTH, MEASUREMENT_RULE_PREVIEW_LIMIT } from '@app/module/client';
import { Alert, Button, Spinner, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { PatternRefusal, PreviewedUniqueFinding, RuleCondition } from '../measurement-rules-utils';
import { CutText, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatNumber } from '../../../utils/format-number';
import { OneLineChips } from '../../asset-dependencies/components/one-line-chips';
import { cellLinkClassName, stopRowClick } from '../../controls/capability/components/control-finding-cells';
import { definitionKindLabel } from '../../definition-mapping/definition-mapping-vocabulary';
import { SourceStack } from '../../integrations/components/source-stack';
import { checkFindingType } from '../../finding-detail/misconfiguration-vocabulary';
import { hasCondition, sourceSlugOf, uniqueFindingAddressOf } from '../measurement-rules-utils';
import { ruleTimeoutMessage } from '../measurement-rule-refusals';

/** The rows the preview lists before Show all, which asks for as many as the server returns. */
export const PREVIEW_FIRST_ROWS = 5;

const RULES_ROUTE = '/$tenantId/{-$organizationId}/settings/engine/measurement-rules/';

export const backreferenceRefusal = (): string => t`An expression cannot refer back to an earlier group, which would slow every sync.`;

export const patternRefusalMessage = (refusal: PatternRefusal, regex: boolean): string => {
  if (refusal === 'backreference') {
    return backreferenceRefusal();
  }
  return regex
    ? t`A regular expression holds ${MAPPING_RULE_TEXT_MAX_LENGTH} characters at most.`
    : t`An exact value holds ${MAPPING_RULE_TEXT_MAX_LENGTH} characters at most.`;
};

interface PreviewQuery {
  condition: RuleCondition,
  mode: MappingRuleMode,
  limit: number,
  /** False while a pattern is refused before the server is asked. */
  enabled: boolean,
}

export const useMappingRulePreview = ({ condition, mode, limit, enabled }: PreviewQuery) => {
  const trpc = useTRPC();
  return useQuery({
    ...trpc.measurementRules.previewMappingRule.queryOptions(
      { condition, mode, limit },
      { placeholderData: (previous) => previous, retry: false },
    ),
    enabled: enabled && hasCondition(condition),
  });
};

const UniqueFindingLink: FunctionComponent<{ row: PreviewedUniqueFinding }> = ({ row }) => {
  const address = uniqueFindingAddressOf(row);
  const name = <CutText value={row.name} />;
  if (address === null) {
    return name;
  }
  switch (address.type) {
    case 'cve':
      return (
        <Link from={RULES_ROUTE} to="/$tenantId/{-$organizationId}/findings/cve/$cveId" params={{ cveId: address.cveId }} className={cellLinkClassName} onClick={stopRowClick}>
          {name}
        </Link>
      );
    case 'check':
      return (
        <Link
          from={RULES_ROUTE}
          to="/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/overview"
          params={{ findingType: checkFindingType(address.check, address.kind), check: address.check, kind: address.kind }}
          search={{ detail: address.detail ?? undefined }}
          className={cellLinkClassName}
          onClick={stopRowClick}
        >
          {name}
        </Link>
      );
    case 'technique':
      return (
        <Link
          from={RULES_ROUTE}
          to="/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType"
          params={{ externalId: address.externalId, expectationType: address.expectationType }}
          className={cellLinkClassName}
          onClick={stopRowClick}
        >
          {name}
        </Link>
      );
  }
};

const columns = (): Array<ColumnDefWithOptionsHeader<PreviewedUniqueFinding, unknown>> => [
  { id: 'name', accessorKey: 'name', header: t`Unique finding`, size: 220, cell: ({ row }): ReactElement => <UniqueFindingLink row={row.original} /> },
  { id: 'kind', accessorFn: (row) => definitionKindLabel(row.kind), header: t`Type`, size: 130, cell: ({ row }): ReactElement => <CutText value={definitionKindLabel(row.original.kind)} /> },
  { id: 'code', accessorFn: (row) => row.code ?? '', header: t`Code`, size: 170, cell: ({ row }): ReactElement => (row.original.code === null ? <EmptyValue /> : <CutText value={row.original.code} />) },
  {
    id: 'sources',
    accessorFn: (row) => row.sources.join(' '),
    enableSorting: false,
    header: t`Sources`,
    size: 90,
    cell: ({ row }): ReactElement => <SourceStack sources={row.original.sources.flatMap(sourceSlugOf)} />,
  },
  {
    id: 'subSource',
    accessorFn: (row) => row.subSources.join(' '),
    header: t`Sub-source`,
    size: 110,
    cell: ({ row }): ReactElement => {
      const [only, ...more] = row.original.subSources;
      if (only === undefined) {
        return <EmptyValue />;
      }
      return more.length === 0
        ? <CutText value={only} />
        : <OneLineChips items={row.original.subSources.map((subSource) => ({ key: subSource, label: subSource }))} />;
    },
  },
  { id: 'assets', accessorKey: 'assets', header: t`Assets`, size: 70, cell: ({ row }): ReactElement => <span className="tabular-nums">{formatNumber(row.original.assets)}</span> },
];

const TargetedSection: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <section aria-labelledby="measurement-rule-targeted" aria-live="polite" className="flex flex-col gap-3">
    <Text as="h3" variant="title-xs" id="measurement-rule-targeted">{t`Findings it targets`}</Text>
    {children}
  </section>
);

interface MeasurementRulePreviewProps {
  condition: RuleCondition,
  /** The reason a code or name pattern cannot be previewed, read before the server is asked. */
  refusal: { refusal: PatternRefusal, regex: boolean } | null,
  preview: ReturnType<typeof useMappingRulePreview>,
  limit: number,
  onShowAll: () => void,
}

/** The unique findings a draft rule targets, refreshed as its conditions change. */
export const MeasurementRulePreview: FunctionComponent<MeasurementRulePreviewProps> = ({ condition, refusal, preview, limit, onShowAll }) => {
  if (!hasCondition(condition)) {
    return (
      <TargetedSection>
        <Text variant="content-compact" className="text-default-secondary">{t`Add a condition to see the unique findings this rule targets.`}</Text>
      </TargetedSection>
    );
  }
  if (refusal !== null) {
    return <TargetedSection><Alert severity="error" title={patternRefusalMessage(refusal.refusal, refusal.regex)} /></TargetedSection>;
  }
  if (preview.isError) {
    return <TargetedSection><Alert severity="error" title={ruleTimeoutMessage(preview.error.data?.reason) ?? preview.error.message} /></TargetedSection>;
  }
  if (preview.data === undefined) {
    return <TargetedSection><Spinner label={t`Reading the unique findings it targets`} /></TargetedSection>;
  }
  const { definitions, assets, uniqueFindings } = preview.data;
  if (definitions === 0) {
    return (
      <TargetedSection>
        <Text variant="content-compact" className="text-default-secondary">{t`No unique finding matches today. The rule still applies to findings that arrive later.`}</Text>
      </TargetedSection>
    );
  }
  const shown = uniqueFindings.length;
  const assetCount = plural(assets, { one: '# asset', other: '# assets' });
  return (
    <TargetedSection>
      <Text variant="content-compact" className="text-default-secondary">
        {plural(definitions, { one: `Targets # unique finding, on ${assetCount}.`, other: `Targets # unique findings, on ${assetCount}.` })}
      </Text>
      <TooltipHintProvider>
        <DataPageLayout
          data={uniqueFindings}
          columns={columns()}
          storageKey="measurement-rule-preview"
          isLoading={false}
          isPlaceholderData={preview.isPlaceholderData}
          hideToolbar
          hidePagination
          fixedColumnWidths
        />
      </TooltipHintProvider>
      {definitions > shown && (
        <div className="flex items-center gap-3">
          <Text variant="content-compact" className="text-default-secondary">
            {plural(shown, { one: 'The first # is shown.', other: 'The first # are shown.' })}
          </Text>
          {limit < MEASUREMENT_RULE_PREVIEW_LIMIT && (
            <Button type="button" priority="tertiary" size="sm" onClick={onShowAll}>
              {definitions <= MEASUREMENT_RULE_PREVIEW_LIMIT ? t`Show all ${definitions}` : t`Show the first ${MEASUREMENT_RULE_PREVIEW_LIMIT}`}
            </Button>
          )}
        </div>
      )}
    </TargetedSection>
  );
};
