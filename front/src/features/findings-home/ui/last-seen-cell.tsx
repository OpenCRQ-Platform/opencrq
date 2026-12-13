import type { StaleTest } from '@app/module/client';
import { Icon, Text } from '@filigran/design-system';
import { plural } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { TooltipHint } from '../../../components/shared/tooltip-hint';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDate } from '../../../utils';

const staleTestHint = (lastTestedAt: string | Date, { afterDays, counts }: StaleTest): string => {
  const date = formatDate(lastTestedAt);
  return counts
    ? plural(afterDays, {
      one: `Last tested on ${date}. No test for more than # day. It still counts: no validity of a test result is set in the settings.`,
      other: `Last tested on ${date}. No test for more than # days. It still counts: no validity of a test result is set in the settings.`,
    })
    : plural(afterDays, {
      one: `Last tested on ${date}. No test for more than # day, the validity of a test result set in the settings: it no longer counts.`,
      other: `Last tested on ${date}. No test for more than # days, the validity of a test result set in the settings: it no longer counts.`,
    });
};

/**
 * A finding's last sighting, or for an expectation whose last test is stale, how long ago it was
 * tested, in place of the date. Rendered inside a `TooltipHintProvider`.
 */
export const LastSeenCell: FunctionComponent<{ lastEvaluatedAt: string | Date | null, staleTest?: StaleTest | null }> = ({ lastEvaluatedAt, staleTest }) => {
  if (lastEvaluatedAt === null) {
    return <EmptyValue />;
  }
  if (staleTest == null) {
    return <span className="text-default-secondary">{formatDate(lastEvaluatedAt)}</span>;
  }
  const hint = staleTestHint(lastEvaluatedAt, staleTest);
  return (
    <TooltipHint hint={hint}>
      <Text as="span" variant="content-base" className="inline-flex min-w-0 items-center gap-1.5 text-feedback-warning-primary">
        <Icon name="clock" size={16} />
        <span className="truncate">{plural(staleTest.days, { one: 'Last tested # day ago', other: 'Last tested # days ago' })}</span>
        <span className="sr-only">{hint}</span>
      </Text>
    </TooltipHint>
  );
};
