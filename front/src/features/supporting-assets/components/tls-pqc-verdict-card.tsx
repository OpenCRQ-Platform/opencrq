import { Chip, Text } from '@filigran/design-system';
import type { ChipSeverity } from '@filigran/design-system';
import type { MisconfigurationKind } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { CheckVerdictTest } from '../../../utils';
import type { CheckVerdictTestOrigin } from './check-verdict-source';
import { CardField, InfoField, InfoTooltip, MetricInfo, SectionCard, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { checkVerdictTestLink, formatDate, openaevLink } from '../../../utils';
import { misconfigurationKindLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { checkVerdictTestedByLabel, ExternalLink, MisconfigurationCount } from './check-verdict-source';

type TlsPqcVerdict = 'passed' | 'failed' | 'skipped';
type TlsPqcVerdictSource = 'trace' | 'deduction';

export interface TlsPqcVerdictReading extends CheckVerdictTest, CheckVerdictTestOrigin {
  verdict: TlsPqcVerdict,
  source: TlsPqcVerdictSource,
  checkedAt: string,
  /** Null when the run was read before its misconfigurations were kept. */
  misconfigurationKinds: Array<MisconfigurationKind> | null,
}

export const TLS_PQC_VERDICT_SEVERITY: Record<TlsPqcVerdict, ChipSeverity> = {
  passed: 'low',
  failed: 'high',
  skipped: 'neutral',
};

export const tlsPqcVerdictLabel = (verdict: TlsPqcVerdict): string => {
  switch (verdict) {
    case 'passed': return t({ message: 'Passed', context: 'post-quantum TLS check verdict' });
    case 'failed': return t({ message: 'Failed', context: 'post-quantum TLS check verdict' });
    case 'skipped': return t({ message: 'Skipped', context: 'post-quantum TLS check verdict' });
  }
};

export const tlsPqcSourceLabel = (source: TlsPqcVerdictSource): string => {
  switch (source) {
    case 'trace': return t`Reported by the check for this asset`;
    case 'deduction': return t`Deduced from the check's targets and findings`;
  }
};

/**
 * A test with no link to open (OpenAEV not configured): a named state, never the raw test id, which
 * stays reachable in the tooltip for a person who needs to find the test by hand (Design standards s.5).
 */
const TestLinkUnavailable: FunctionComponent<{ testId: string }> = ({ testId }) => (
  <TooltipHint hint={t`OpenAEV test id: ${testId}`}>
    <span className="block min-w-0 truncate text-default-secondary"><Trans>Test in OpenAEV, link unavailable</Trans></span>
  </TooltipHint>
);

/** The test a verdict comes from in OpenAEV, or its asset once a relaunch deleted that test. */
const TlsPqcTestLink: FunctionComponent<{ reading: TlsPqcVerdictReading, openaevUrl: string | null }> = ({ reading, openaevUrl }) => {
  const href = checkVerdictTestLink(openaevUrl, reading);
  if (!reading.injectGone) {
    return href === null ? <TestLinkUnavailable testId={reading.injectId} /> : <ExternalLink href={href}><Trans>Open in OpenAEV</Trans></ExternalLink>;
  }
  return (
    <div className="flex flex-col gap-1">
      <Text variant="content-compact" className="text-default-secondary"><Trans>This test was relaunched since and no longer exists in OpenAEV.</Trans></Text>
      {href !== null && <ExternalLink href={href}><Trans>Open the asset in OpenAEV</Trans></ExternalLink>}
    </div>
  );
};

/** The asset's own page in OpenAEV, which OpenAEV serves for an endpoint only. */
const OpenaevEndpointField: FunctionComponent<{ reading: TlsPqcVerdictReading, openaevUrl: string | null }> = ({ reading, openaevUrl }) => {
  const href = reading.openaevAssetIsEndpoint
    ? openaevLink(openaevUrl, reading.openaevTenantId, { kind: 'endpoint', assetId: reading.openaevAssetId })
    : null;
  return href === null ? null : (
    <CardField title={t`Asset in OpenAEV`}>
      <ExternalLink href={href}><Trans>Open the endpoint in OpenAEV</Trans></ExternalLink>
    </CardField>
  );
};

type HistoryRow = TlsPqcVerdictReading & { id: string };

/**
 * The column widths of the History table, laid out fixed (`DataPageLayout` `fixedColumnWidths`) and
 * adding up to the card's width on the narrowest screen it spans, so it never scrolls sideways
 * (Design standards s.3). The source of a verdict is in the question mark beside its chip, as on
 * the third party's endpoints.
 */
const HISTORY_COLUMN_SIZES = { checkedAt: 120, verdict: 130, testedBy: 220, misconfigurations: 150, test: 150 } as const;

const misconfigurationLabels = (kinds: ReadonlyArray<MisconfigurationKind> | null): Array<string> | null =>
  (kinds === null ? null : kinds.map(misconfigurationKindLabel));

const historyColumns = (openaevUrl: string | null): Array<ColumnDefWithOptionsHeader<HistoryRow, unknown>> => [
  {
    id: 'checkedAt',
    header: t`Checked on`,
    size: HISTORY_COLUMN_SIZES.checkedAt,
    cell: ({ row }): ReactElement => <span>{formatDate(row.original.checkedAt)}</span>,
  },
  {
    id: 'verdict',
    header: t`Verdict`,
    size: HISTORY_COLUMN_SIZES.verdict,
    cell: ({ row }): ReactElement => (
      <div className="flex min-w-0 items-center gap-1">
        <Chip severity={TLS_PQC_VERDICT_SEVERITY[row.original.verdict]} label={tlsPqcVerdictLabel(row.original.verdict)} />
        <InfoTooltip label={t`Where this verdict comes from`}>{tlsPqcSourceLabel(row.original.source)}</InfoTooltip>
      </div>
    ),
  },
  {
    id: 'testedBy',
    header: t`Tested by`,
    size: HISTORY_COLUMN_SIZES.testedBy,
    cell: ({ row }): ReactElement => <span className="block min-w-0 truncate">{checkVerdictTestedByLabel(row.original)}</span>,
  },
  {
    id: 'misconfigurations',
    header: t`Misconfigurations`,
    size: HISTORY_COLUMN_SIZES.misconfigurations,
    cell: ({ row }): ReactElement => <MisconfigurationCount labels={misconfigurationLabels(row.original.misconfigurationKinds)} />,
  },
  {
    id: 'test',
    header: t`Test`,
    size: HISTORY_COLUMN_SIZES.test,
    cell: ({ row }): ReactElement => {
      const href = checkVerdictTestLink(openaevUrl, row.original);
      if (href === null) {
        return <TestLinkUnavailable testId={row.original.injectId} />;
      }
      return <ExternalLink href={href}><span className="block min-w-0 truncate"><Trans>Open in OpenAEV</Trans></span></ExternalLink>;
    },
  },
];

/** Every run of the check that reached the asset, most recent first. */
const TlsPqcVerdictHistory: FunctionComponent<{ history: ReadonlyArray<TlsPqcVerdictReading>, openaevUrl: string | null }> = ({ history, openaevUrl }) => (
  <div className="col-span-full flex flex-col gap-2">
    <Text as="h3" variant="title-xs"><Trans>History</Trans></Text>
    <DataPageLayout
      data={history.map((entry) => ({ ...entry, id: `${entry.injectId}:${entry.checkedAt}` }))}
      columns={historyColumns(openaevUrl)}
      isLoading={false}
      storageKey="tlsPqcVerdictHistory"
      enableSorting={false}
      hideToolbar
      fixedColumnWidths
    />
  </div>
);

/**
 * The asset's latest verdict of OpenAEV's post-quantum TLS check, the test it comes from and the
 * asset in OpenAEV, above every run that reached it when `history` is given. `openaevUrl` is null
 * while OpenAEV is not configured.
 */
export const TlsPqcVerdictCard: FunctionComponent<{
  reading: TlsPqcVerdictReading,
  history?: ReadonlyArray<TlsPqcVerdictReading>,
  openaevUrl: string | null,
}> = ({ reading, history, openaevUrl }) => (
  <TooltipHintProvider>
    <SectionCard
      title={(
        <span className="flex items-center gap-1.5">
          {t`Post-quantum TLS check`}
          <MetricInfo
            title={t`Post-quantum TLS check`}
            what={t`The latest result of OpenAEV's post-quantum TLS check on this asset: passed when the asset negotiates a hybrid post-quantum key exchange, failed when it does not or the handshake failed, skipped when it was not tested. Its other defects are listed as findings and do not fail it.`}
            how={t`Whether the asset was tested is read from the check's own result for this asset when it sends one, otherwise from the latest check that targeted it. The verdict comes from the key exchange findings that check reported on it.`}
          />
        </span>
      )}
      contentClassName="grid grid-cols-2 md:grid-cols-3"
    >
      <CardField title={t`Verdict`}>
        <Chip severity={TLS_PQC_VERDICT_SEVERITY[reading.verdict]} label={tlsPqcVerdictLabel(reading.verdict)} />
      </CardField>
      <InfoField title={t`Checked on`} value={formatDate(reading.checkedAt)} />
      <InfoField title={t`Tested by`} value={checkVerdictTestedByLabel(reading)} />
      <InfoField title={t`Source`} value={tlsPqcSourceLabel(reading.source)} />
      <CardField title={t`Test`}>
        <TlsPqcTestLink reading={reading} openaevUrl={openaevUrl} />
      </CardField>
      <OpenaevEndpointField reading={reading} openaevUrl={openaevUrl} />
      {history !== undefined && history.length > 0 && <TlsPqcVerdictHistory history={history} openaevUrl={openaevUrl} />}
    </SectionCard>
  </TooltipHintProvider>
);
