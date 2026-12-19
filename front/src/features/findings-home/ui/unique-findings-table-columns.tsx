import { Chip, Text } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import type { ReactElement, ReactNode } from 'react';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { UniqueFindingTableRow } from '../unique-findings-table-utils';
import { EmptyValue } from '../../../components/ui/empty-value';
import { ControlIdPill, CutText, InfoTooltip, TooltipHintProvider } from '../../../components/shared';
import { SourceStack } from '../../integrations/components/source-stack';
import { ScoreGaugeMark, severityBandFigureColor, severityBandLabel, UnscoredMark } from '../../finding-score';
import { formatList, getExpectationTypeLabel } from '../../../utils';
import { formatNumber } from '../../../utils/format-number';
import { checkDisplayName } from '../../finding-detail/misconfiguration-vocabulary';
import { findingTypeLabel } from './finding-type-filter';

const VulnerabilityCell = ({ row, marks }: { row: UniqueFindingTableRow, marks?: ReactNode }): ReactElement => {
  if (row.name === '') {
    return <EmptyValue />;
  }
  if (row.misconfigurationKind !== null || row.checkName !== null) {
    return <span className="truncate font-medium">{checkDisplayName({ checkTitle: row.checkTitle, kind: row.misconfigurationKind, detail: row.misconfigurationDetail })}</span>;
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
const joinedOrEmpty = (values: Array<string>): ReactElement => {
  if (values.length === 0) {
    return <EmptyValue />;
  }
  const joined = formatList(values);
  return <TooltipHintProvider><CutText value={joined}><span>{joined}</span></CutText></TooltipHintProvider>;
};

/**
 * An attack group's cell, one column per level. A group holds a technique and a function, so the
 * controls and procedures of its findings may be several, listed on one line.
 */
const attackCellColumns = <T extends UniqueFindingTableRow>(): Array<ColumnDefWithOptionsHeader<T, unknown>> => [
  {
    id: 'attackControls',
    accessorFn: (row) => row.attackControls.join(','),
    enableSorting: false,
    header: t`Control`,
    size: 140,
    cell: ({ row }): ReactElement => (row.original.attackControls.length === 0
      ? <EmptyValue />
      : (
        <span className="flex items-center gap-1 overflow-hidden">
          {row.original.attackControls.map((control) => <ControlIdPill key={control} externalId={control} size="compact" />)}
        </span>
      )),
  },
  {
    id: 'attackFunction',
    accessorFn: (row) => row.expectationType ?? undefined,
    enableSorting: false,
    header: t`Function`,
    size: 120,
    cell: ({ row }): ReactElement => {
      const { expectationType } = row.original;
      if (expectationType === null) {
        return <EmptyValue />;
      }
      return <span>{expectationType === 'prevention' ? t`Prevention` : t`Detection`}</span>;
    },
  },
  {
    id: 'attackTechnique',
    accessorFn: (row) => row.name,
    enableSorting: false,
    header: t`Technique`,
    size: 120,
    cell: ({ row }): ReactElement => (row.original.name === '' ? <EmptyValue /> : <span className="font-mono">{row.original.name}</span>),
  },
  {
    id: 'attackProcedures',
    accessorFn: (row) => row.attackProcedures.join(','),
    enableSorting: false,
    header: t`Procedure`,
    size: 240,
    cell: ({ row }): ReactElement => joinedOrEmpty(row.original.attackProcedures),
  },
];

export const uniqueFindingsTableColumns = <T extends UniqueFindingTableRow = UniqueFindingTableRow>(
  renderRowMarks?: (row: T) => ReactNode,
  { withType = false, withAttackCell = false }: { withType?: boolean, withAttackCell?: boolean } = {},
): Array<ColumnDefWithOptionsHeader<T, unknown>> => [
  {
    id: 'name',
    accessorFn: (row) => row.name,
    header: withType ? t`Finding` : t`Vulnerability`,
    size: 280,
    cell: ({ row }): ReactElement => <VulnerabilityCell row={row.original} marks={row.original.kind === 'cve' ? renderRowMarks?.(row.original) : undefined} />,
  },
  ...(withAttackCell ? attackCellColumns<T>() : []),
  ...(withType
    ? [{
      id: 'type',
      accessorFn: (row: T) => row.type,
      enableSorting: false,
      header: t`Type`,
      // Wide enough for the French misconfiguration label.
      size: 210,
      cell: ({ row }: { row: { original: T } }): ReactElement => <Chip label={findingTypeLabel(row.original.type)} />,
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
