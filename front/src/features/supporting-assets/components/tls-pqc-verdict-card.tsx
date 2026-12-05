import { Chip } from '@filigran/design-system';
import type { ChipSeverity } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { CardField, InfoField, MetricInfo, SectionCard } from '../../../components/shared';
import { formatDate } from '../../../utils';

type TlsPqcVerdict = 'passed' | 'failed' | 'skipped';
type TlsPqcVerdictSource = 'trace' | 'deduction';

export interface TlsPqcVerdictReading {
  verdict: TlsPqcVerdict,
  source: TlsPqcVerdictSource,
  checkedAt: string,
}

const VERDICT_SEVERITY: Record<TlsPqcVerdict, ChipSeverity> = {
  passed: 'low',
  failed: 'high',
  skipped: 'neutral',
};

const verdictLabel = (verdict: TlsPqcVerdict): string => {
  switch (verdict) {
    case 'passed': return t({ message: 'Passed', context: 'post-quantum TLS check verdict' });
    case 'failed': return t({ message: 'Failed', context: 'post-quantum TLS check verdict' });
    case 'skipped': return t({ message: 'Skipped', context: 'post-quantum TLS check verdict' });
  }
};

const sourceLabel = (source: TlsPqcVerdictSource): string => {
  switch (source) {
    case 'trace': return t`Reported by the check for this asset`;
    case 'deduction': return t`Deduced from the check's findings`;
  }
};

/** The asset's latest verdict of OpenAEV's post-quantum TLS check. */
export const TlsPqcVerdictCard: FunctionComponent<{ reading: TlsPqcVerdictReading }> = ({ reading }) => (
  <SectionCard
    title={(
      <span className="flex items-center gap-1.5">
        {t`Post-quantum TLS check`}
        <MetricInfo
          title={t`Post-quantum TLS check`}
          what={t`The latest result of OpenAEV's post-quantum TLS check on this asset: passed when it found no defect, failed when it found one, skipped when it found no address to test.`}
          how={t`Read from the check's own result for this asset when it sends one. Otherwise deduced from the latest check that targeted the asset: failed when it reported a finding on it.`}
        />
      </span>
    )}
    contentClassName="grid grid-cols-2"
  >
    <CardField title={t`Verdict`}>
      <Chip severity={VERDICT_SEVERITY[reading.verdict]} label={verdictLabel(reading.verdict)} />
    </CardField>
    <InfoField title={t`Checked on`} value={formatDate(reading.checkedAt)} />
    <InfoField className="col-span-2" title={t`Source`} value={sourceLabel(reading.source)} />
  </SectionCard>
);
