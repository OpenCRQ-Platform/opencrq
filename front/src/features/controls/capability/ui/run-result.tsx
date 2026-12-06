import { Chip } from '@filigran/design-system';
import type { ChipSeverity } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { EmptyValue } from '../../../../components/ui/empty-value';

export type CheckVerdict = 'passed' | 'failed' | 'skipped';

export const CHECK_VERDICT_SEVERITY: Record<CheckVerdict, ChipSeverity> = {
  failed: 'high',
  skipped: 'neutral',
  passed: 'low',
};

export const checkVerdictLabel = (verdict: CheckVerdict): string => {
  switch (verdict) {
    case 'failed': return t({ message: 'Failed', context: 'check verdict' });
    case 'skipped': return t({ message: 'Skipped', context: 'check verdict' });
    case 'passed': return t({ message: 'Passed', context: 'check verdict' });
  }
};

/** What a run found, each asset counted once: its passes and failures, and its skips when it had some. */
export const RunResult: FunctionComponent<{ result: { passed: number, failed: number, skipped: number } | null }> = ({ result }) => {
  if (result === null) {
    return <EmptyValue />;
  }
  return (
    <span className="flex flex-wrap gap-1">
      <Chip severity={CHECK_VERDICT_SEVERITY.passed} label={plural(result.passed, { one: '# passed', other: '# passed' })} />
      <Chip severity={CHECK_VERDICT_SEVERITY.failed} label={plural(result.failed, { one: '# failed', other: '# failed' })} />
      {result.skipped > 0 && <Chip severity={CHECK_VERDICT_SEVERITY.skipped} label={plural(result.skipped, { one: '# skipped', other: '# skipped' })} />}
    </span>
  );
};
