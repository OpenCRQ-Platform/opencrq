import { Chip, Text } from '@filigran/design-system';
import type { ReactElement } from 'react';
import { plural, t } from '@lingui/core/macro';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { FindingMisconfiguration, FindingTableRow } from '../findings-table-utils';
import { EmptyValue } from '../../../components/ui/empty-value';
import { SourceStack } from '../../integrations/components/source-stack';
import { AssetName } from '../../../components/shared/asset-name';
import { CutText } from '../../../components/shared/cut-text';
import { ControlIdPill } from '../../../components/shared/control-id-pill';
import { TooltipHintProvider } from '../../../components/shared/tooltip-hint';
import { checkDisplayName, FindingListStateChip, noEngineEffectLabel, unrecognisedLinesText } from '../../finding-detail';
import { ScoreGaugeMark, severityBandLabel, UnscoredMark } from '../../finding-score';
import { getAssetCategoryLabel } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { findingTypeLabel } from './finding-type-filter';
import { LastSeenCell } from './last-seen-cell';

const misconfigurationDetail = ({ kind, detail, title, line }: FindingMisconfiguration): string =>
  (line === null ? checkDisplayName({ checkTitle: title, kind, detail }) : unrecognisedLinesText(line));

interface FindingsTableColumnsOptions {
  /** The state column only earns its width when the filter lets a dismissed finding through, whose chip names what dismissed it. */
  showState: boolean,
  /** Off on a single asset's own list, where every row would repeat the page's asset. */
  showAsset: boolean,
  /** On the lists whose State filter reads the list states. */
  showReappearances?: boolean,
  /** When the list holds attack simulations alone, whose rows each name one cell. */
  showAttackCell?: boolean,
}

/** An attack's cell, one column per level: control, function, technique, procedure. */
const attackCellColumns = <T extends FindingTableRow>(): Array<ColumnDefWithOptionsHeader<T, unknown>> => [
  {
    id: 'attackControl',
    accessorFn: (row) => row.attack?.control ?? undefined,
    enableSorting: false,
    header: t`Control`,
    size: 110,
    cell: ({ row }): ReactElement => {
      const control = row.original.attack?.control ?? null;
      return control === null ? <EmptyValue /> : <ControlIdPill externalId={control} size="compact" />;
    },
  },
  {
    id: 'attackFunction',
    accessorFn: (row) => row.attack?.function ?? undefined,
    enableSorting: false,
    header: t`Function`,
    size: 120,
    cell: ({ row }): ReactElement => {
      const capabilityFunction = row.original.attack?.function ?? null;
      return capabilityFunction === null ? <EmptyValue /> : <span>{capabilityFunction === 'prevent' ? t`Prevention` : t`Detection`}</span>;
    },
  },
  {
    id: 'attackTechnique',
    accessorFn: (row) => row.attack?.technique ?? undefined,
    enableSorting: false,
    header: t`Technique`,
    size: 120,
    cell: ({ row }): ReactElement => {
      const technique = row.original.attack?.technique ?? null;
      return technique === null ? <EmptyValue /> : <span className="font-mono">{technique}</span>;
    },
  },
  {
    id: 'attackProcedure',
    accessorFn: (row) => row.attack?.procedure ?? undefined,
    enableSorting: false,
    header: t`Procedure`,
    size: 240,
    cell: ({ row }): ReactElement => {
      const procedure = row.original.attack?.procedure ?? null;
      return procedure === null
        ? <EmptyValue />
        : <TooltipHintProvider><CutText value={procedure}><span>{procedure}</span></CutText></TooltipHintProvider>;
    },
  },
];

export const findingsTableColumns = <T extends FindingTableRow>(
  { showState, showAsset, showReappearances = false, showAttackCell = false }: FindingsTableColumnsOptions,
): Array<ColumnDefWithOptionsHeader<T, unknown>> => {
  const attackColumns: Array<ColumnDefWithOptionsHeader<T, unknown>> = showAttackCell ? attackCellColumns<T>() : [];

  const stateColumns: Array<ColumnDefWithOptionsHeader<T, unknown>> = showState
    ? [{
      id: 'currentState',
      accessorFn: (row) => row.listState,
      header: t`State`,
      size: 170,
      cell: ({ row }): ReactElement => <FindingListStateChip state={row.original.listState} type={row.original.kind} dismissalType={row.original.dismissalType} />,
    }]
    : [];

  const reappearanceColumns: Array<ColumnDefWithOptionsHeader<T, unknown>> = showReappearances
    ? [{
      id: 'reappearanceCount',
      accessorFn: (row) => row.reappearanceCount,
      enableSorting: false,
      header: t`Reappearances`,
      size: 140,
      cell: ({ row }): ReactElement => (
        row.original.reappearanceCount === 0
          ? <EmptyValue />
          : <span>{row.original.reappearanceCount}</span>
      ),
    }]
    : [];

  const assetNameColumns: Array<ColumnDefWithOptionsHeader<T, unknown>> = showAsset
    ? [
      {
        id: 'assetName',
        accessorFn: (row) => assetNameText({ name: row.assetName, derivedName: row.assetDerivedName }, t`Unnamed asset`),
        header: t`Asset`,
        size: 220,
        cell: ({ row }): ReactElement => (
          <AssetName name={row.original.assetName} derivedName={row.original.assetDerivedName} className="font-medium truncate" />
        ),
      },
    ]
    : [];

  const assetTypeColumns: Array<ColumnDefWithOptionsHeader<T, unknown>> = showAsset
    ? [
      {
        id: 'assetCategoryId',
        accessorFn: (row) => row.assetCategoryId,
        header: t`Asset type`,
        size: 150,
        cell: ({ row }): ReactElement => (
          row.original.assetCategoryId === null
            ? <EmptyValue />
            : <Chip label={getAssetCategoryLabel(row.original.assetCategoryId)} />
        ),
      },
    ]
    : [];

  return [
    {
      id: 'name',
      accessorFn: (row) => row.name,
      header: t`Finding`,
      size: 480,
      cell: ({ row }): ReactElement => {
        const { name, misconfiguration } = row.original;
        if (misconfiguration !== null) {
          const checkName = misconfigurationDetail(misconfiguration);
          return (
            <span className="flex items-center gap-2 min-w-0">
              <Text as="span" variant="content-base" className="font-medium truncate" title={checkName}>{checkName}</Text>
              {!misconfiguration.counted && <Chip label={noEngineEffectLabel()} className="shrink-0" />}
            </span>
          );
        }
        const detail = row.original.detail;
        return name === ''
          ? <EmptyValue />
          : (
            <span className="flex items-center gap-2 min-w-0">
              <span className="font-mono font-medium shrink-0">{name}</span>
              {detail && (
                // The detail is the only text saying what is wrong (a weakness runs to 500 characters): cut, it is shown whole on hover.
                <TooltipHintProvider>
                  <CutText value={detail}>
                    <Text as="span" variant="content-compact" className="text-default-secondary">{detail}</Text>
                  </CutText>
                </TooltipHintProvider>
              )}
            </span>
          );
      },
    },
    ...assetNameColumns,
    ...attackColumns,
    {
      id: 'kind',
      accessorFn: (row) => findingTypeLabel(row.kind),
      header: t`Type`,
      size: 160,
      cell: ({ row }): ReactElement => <Chip label={findingTypeLabel(row.original.kind)} />,
    },
    {
      id: 'score',
      accessorFn: (row) => row.score ?? undefined,
      sortUndefined: 'last',
      header: t`Score`,
      size: 130,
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
          <ScoreGaugeMark
            score={score}
            band={band}
            label={t`Finding score: ${score} out of 100, ${bandWord} band`}
          />
        );
      },
    },
    ...assetTypeColumns,
    ...reappearanceColumns,
    ...stateColumns,
    {
      id: 'connectorSource',
      accessorFn: (row) => row.sources.join(','),
      enableSorting: false,
      header: t`Source`,
      size: 100,
      cell: ({ row }): ReactElement => <SourceStack sources={row.original.sources} />,
    },
    {
      id: 'lastEvaluatedAt',
      accessorFn: (row) => row.lastEvaluatedAt,
      sortUndefined: 'last',
      header: t`Last seen`,
      size: 210,
      cell: ({ row }): ReactElement => (
        <TooltipHintProvider>
          <LastSeenCell lastEvaluatedAt={row.original.lastEvaluatedAt} staleTest={row.original.staleTest} />
        </TooltipHintProvider>
      ),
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
};
