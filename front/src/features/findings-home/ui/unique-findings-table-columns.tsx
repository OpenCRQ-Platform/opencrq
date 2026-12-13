import { Chip, Text } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import type { ReactElement, ReactNode } from 'react';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { UniqueFindingTableRow } from '../unique-findings-table-utils';
import { EmptyValue } from '../../../components/ui/empty-value';
import { InfoTooltip } from '../../../components/shared';
import { SourceStack } from '../../integrations/components/source-stack';
import { ScoreGaugeMark, severityBandFigureColor, severityBandLabel, UnscoredMark } from '../../finding-score';
import { getExpectationTypeLabel } from '../../../utils';
import { formatNumber } from '../../../utils/format-number';
import { configurationCheckName } from '../../finding-detail/misconfiguration-vocabulary';
import { findingTypeLabel } from './finding-type-filter';

const FINDING_TYPE_OF_KIND = { cve: 'vulnerability', technique: 'technique', misconfiguration: 'misconfiguration' } as const;

const VulnerabilityCell = ({ row, marks }: { row: UniqueFindingTableRow, marks?: ReactNode }): ReactElement => {
  if (row.name === '') {
    return <EmptyValue />;
  }
  if (row.misconfigurationKind !== null) {
    return <span className="truncate font-medium">{row.misconfigurationDetail ?? configurationCheckName(row.misconfigurationKind)}</span>;
  }
  if (row.kind === 'technique') {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 font-mono font-medium">{row.name}</span>
        {row.detail !== null && <span className="truncate font-medium">{row.detail}</span>}
        {row.expectationType !== null && <Chip label={getExpectationTypeLabel(row.expectationType)} />}
      </span>
    );
  }
  return (
    <span className="flex min-w-0 flex-col">
      <span className="flex items-center gap-1.5">
        <span className="font-mono font-medium">{row.name}</span>
        {marks}
      </span>
      {row.detail !== null && <Text as="span" variant="content-compact" className="truncate text-default-secondary">{row.detail}</Text>}
    </span>
  );
};

const ScoreHeader = (): ReactElement => (
  <span className="flex items-center gap-1.5">
    {t`Score`}
    {/* The header sorts on click: the tooltip's own click must not reach it. */}
    <span onClick={(event) => event.stopPropagation()}>
      <InfoTooltip label={t`About the score`} side="bottom">
        <span>
          <Trans>The worst finding's score, raised when the vulnerability reaches other assets at a close level. Capped at 100.</Trans>
        </span>
        <span className="text-default-secondary">
          <Trans>A worst finding at 85 on 1,000 assets gives 91, in the critical band.</Trans>
        </span>
      </InfoTooltip>
    </span>
  </span>
);

/**
 * `renderRowMarks` adds marks beside a CVE's identifier (the OpenCTI / OpenAEV counterparts of the
 * vulnerability); a technique or misconfiguration row never carries any.
 */
export const uniqueFindingsTableColumns = <T extends UniqueFindingTableRow = UniqueFindingTableRow>(
  renderRowMarks?: (row: T) => ReactNode,
  { withType = false }: { withType?: boolean } = {},
): Array<ColumnDefWithOptionsHeader<T, unknown>> => [
  {
    id: 'name',
    accessorFn: (row) => row.name,
    header: withType ? t`Finding` : t`Vulnerability`,
    size: 280,
    cell: ({ row }): ReactElement => <VulnerabilityCell row={row.original} marks={row.original.kind === 'cve' ? renderRowMarks?.(row.original) : undefined} />,
  },
  ...(withType
    ? [{
      id: 'type',
      accessorFn: (row: T) => row.kind,
      enableSorting: false,
      header: t`Type`,
      // Wide enough for the French misconfiguration label.
      size: 210,
      cell: ({ row }: { row: { original: T } }): ReactElement => <Chip label={findingTypeLabel(FINDING_TYPE_OF_KIND[row.original.kind])} />,
    }, {
      id: 'test',
      accessorFn: (row: T) => row.misconfigurationCheck,
      enableSorting: false,
      header: t`Test`,
      size: 110,
      cell: ({ row }: { row: { original: T } }): ReactElement => (row.original.misconfigurationCheck === null
        ? <EmptyValue />
        : <span className="font-mono">{row.original.misconfigurationCheck}</span>),
    }]
    : []),
  {
    id: 'score',
    accessorFn: (row) => row.score ?? undefined,
    sortUndefined: 'last',
    header: (): ReactElement => <ScoreHeader />,
    size: 160,
    cell: ({ row }): ReactElement => {
      const { score, band, pendingVector, nvdRecordMissing } = row.original;
      if (pendingVector) {
        return <UnscoredMark nvdRecordMissing={nvdRecordMissing} />;
      }
      if (score === null || band === null) {
        return <EmptyValue />;
      }
      const bandWord = severityBandLabel(band);
      return (
        <span className="flex items-center gap-2">
          <ScoreGaugeMark score={score} band={band} label={i18n._({ id: 'Unique finding score: {score} out of 100, {bandWord} band', message: 'Unique finding score: {score} out of 100, {bandWord} band', values: { score, bandWord } })} />
          <Chip severity={band} label={bandWord} />
        </span>
      );
    },
  },
  {
    id: 'worstScore',
    accessorFn: (row) => row.worstScore ?? undefined,
    enableSorting: false,
    header: t`Worst finding`,
    size: 130,
    cell: ({ row }): ReactElement => {
      const { worstScore, worstBand } = row.original;
      if (worstScore === null || worstBand === null) {
        return <EmptyValue />;
      }
      return (
        <span className="flex items-baseline gap-1.5">
          <span className="font-medium tabular-nums" style={{ color: severityBandFigureColor(worstBand) }}>{worstScore}</span>
          <Text as="span" variant="content-compact" className="text-default-secondary">{severityBandLabel(worstBand)}</Text>
        </span>
      );
    },
  },
  {
    id: 'affectedAssets',
    accessorFn: (row) => row.affectedAssetCount,
    header: t`Affected assets`,
    size: 130,
    cell: ({ row }): ReactElement => (
      <span className="tabular-nums">{formatNumber(row.original.affectedAssetCount)}</span>
    ),
  },
  {
    id: 'threat',
    accessorFn: (row) => row.epssPercent,
    enableSorting: false,
    header: t`KEV / EPSS`,
    // Wide enough for the longest known-exploited label, the French one, beside its EPSS figure.
    size: 280,
    cell: ({ row }): ReactElement => {
      const { knownExploited, epssPercent } = row.original;
      if (knownExploited !== true && epssPercent === null) {
        return <EmptyValue />;
      }
      return (
        <span className="flex items-center gap-2">
          {knownExploited === true && <Chip severity="critical" label={t`Known exploited`} />}
          {epssPercent !== null && (
            <span className="whitespace-nowrap tabular-nums text-default-secondary">
              <Trans>EPSS {epssPercent}%</Trans>
            </span>
          )}
        </span>
      );
    },
  },
  {
    id: 'connectorSource',
    accessorFn: (row) => row.sources.join(','),
    enableSorting: false,
    header: t`Sources`,
    size: 100,
    cell: ({ row }): ReactElement => <SourceStack sources={row.original.sources} />,
  },
  {
    id: 'ageDays',
    accessorFn: (row) => row.ageDays,
    sortUndefined: 'last',
    header: t`Age`,
    size: 120,
    cell: ({ row }): ReactElement => {
      const days = row.original.ageDays;
      if (days === null) {
        return <EmptyValue />;
      }
      return (
        <span className="text-default-secondary">
          {plural(days, { one: '# day', other: '# days' })}
        </span>
      );
    },
  },
];
