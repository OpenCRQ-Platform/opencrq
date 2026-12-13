import { Chip, Text } from '@filigran/design-system';
import type { ReactElement } from 'react';
import { plural, t } from '@lingui/core/macro';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { FindingKind, FindingMisconfiguration, FindingTableRow } from '../findings-table-utils';
import type { FlawKind } from '../../finding-detail';
import { EmptyValue } from '../../../components/ui/empty-value';
import { SourceStack } from '../../integrations/components/source-stack';
import { AssetName } from '../../../components/shared/asset-name';
import { CutText } from '../../../components/shared/cut-text';
import { TooltipHintProvider } from '../../../components/shared/tooltip-hint';
import { configurationCheckTypeLabel, EvidenceStateChip, misconfigurationFlawKind, misconfigurationLabel, noEngineEffectLabel, unrecognisedLinesText } from '../../finding-detail';
import { ScoreGaugeMark, severityBandLabel, UnscoredMark } from '../../finding-score';
import { formatDate, getAssetCategoryLabel } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';

const flawKindOf = (row: FindingTableRow): FlawKind => {
  if (row.misconfiguration !== null) {
    return misconfigurationFlawKind(row.misconfiguration.check);
  }
  return row.kind === 'vulnerability' ? 'cve' : 'technique';
};

const findingKindLabel = (kind: FindingKind): string => {
  switch (kind) {
    case 'vulnerability': return t`Vulnerability`;
    case 'detection_response': return t`Control Response: Detection`;
    case 'prevention_response': return t`Control Response: Prevention`;
    case 'control_response': return t`Control Response`;
    case 'misconfiguration': return configurationCheckTypeLabel();
  }
};

const misconfigurationDetail = ({ kind, port, detail, line }: FindingMisconfiguration): string =>
  (line === null ? misconfigurationLabel(kind, port, detail) : unrecognisedLinesText(line));

interface FindingsTableColumnsOptions {
  /** The state column only earns its width when the filter lets a dismissed finding through, whose chip names what dismissed it. */
  showState: boolean,
  /** Off on a single asset's own list, where every row would repeat the page's asset. */
  showAsset: boolean,
  /** On the lists whose State filter reads the list states. */
  showReappearances?: boolean,
}

export const findingsTableColumns = <T extends FindingTableRow>(
  { showState, showAsset, showReappearances = false }: FindingsTableColumnsOptions,
): Array<ColumnDefWithOptionsHeader<T, unknown>> => {
  const stateColumns: Array<ColumnDefWithOptionsHeader<T, unknown>> = showState
    ? [{
      id: 'currentState',
      accessorFn: (row) => row.currentState,
      header: t`State`,
      size: 170,
      cell: ({ row }): ReactElement => (
        <EvidenceStateChip
          state={row.original.currentState}
          kind={flawKindOf(row.original)}
          origin={row.original.stateOrigin}
          dismissalType={row.original.dismissalType}
        />
      ),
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

  const assetColumns: Array<ColumnDefWithOptionsHeader<T, unknown>> = showAsset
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
    {
      id: 'kind',
      accessorFn: (row) => findingKindLabel(row.kind),
      header: t`Type`,
      size: 200,
      cell: ({ row }): ReactElement => (
        <Chip label={findingKindLabel(row.original.kind)} />
      ),
    },
    ...stateColumns,
    ...reappearanceColumns,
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
    ...assetColumns,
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
      size: 140,
      cell: ({ row }): ReactElement => (
        row.original.lastEvaluatedAt === null
          ? <EmptyValue />
          : <span className="text-default-secondary">{formatDate(row.original.lastEvaluatedAt)}</span>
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
