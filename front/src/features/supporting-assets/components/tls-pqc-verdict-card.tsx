import { Chip, Icon, Text } from '@filigran/design-system';
import type { ChipSeverity } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { CheckVerdictTest } from '../../../utils';
import { CardField, InfoField, InfoTooltip, MetricInfo, SectionCard, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { checkVerdictTestLink, formatDate } from '../../../utils';

type TlsPqcVerdict = 'passed' | 'failed' | 'skipped';
type TlsPqcVerdictSource = 'trace' | 'deduction';

export interface TlsPqcVerdictReading extends CheckVerdictTest {
  verdict: TlsPqcVerdict,
  source: TlsPqcVerdictSource,
  checkedAt: string,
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

const ExternalLink: FunctionComponent<{ href: string, children: ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 hover:underline">
    {children}
    <Icon name="external-link" size={16} />
  </a>
);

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

type HistoryRow = TlsPqcVerdictReading & { id: string };

/**
 * The column widths of the History table. It sits in the asset's half-width card (365 px at a
 * 1080 px screen), laid out fixed (`DataPageLayout` `fixedColumnWidths`), so the widths add up to
 * it and it never scrolls sideways (Design standards s.3). The source of a verdict is in the
 * question mark beside its chip, as on the third party's endpoints.
 */
const HISTORY_COLUMN_SIZES = { checkedAt: 120, verdict: 124, test: 120 } as const;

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

/** The verdicts of the check on the asset, most recent first, one row per test. */
const TlsPqcVerdictHistory: FunctionComponent<{ history: ReadonlyArray<TlsPqcVerdictReading>, openaevUrl: string | null }> = ({ history, openaevUrl }) => (
  <div className="col-span-2 flex flex-col gap-2">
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
 * The asset's latest verdict of OpenAEV's post-quantum TLS check and the test it comes from, above its
 * most recent verdicts when `history` is given. `openaevUrl` is null while OpenAEV is not configured.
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
      contentClassName="grid grid-cols-2"
    >
      <CardField title={t`Verdict`}>
        <Chip severity={TLS_PQC_VERDICT_SEVERITY[reading.verdict]} label={tlsPqcVerdictLabel(reading.verdict)} />
      </CardField>
      <InfoField title={t`Checked on`} value={formatDate(reading.checkedAt)} />
      <InfoField title={t`Source`} value={tlsPqcSourceLabel(reading.source)} />
      <CardField title={t`Test`}>
        <TlsPqcTestLink reading={reading} openaevUrl={openaevUrl} />
      </CardField>
      {history !== undefined && history.length > 0 && <TlsPqcVerdictHistory history={history} openaevUrl={openaevUrl} />}
    </SectionCard>
  </TooltipHintProvider>
);
