import { Icon, Text } from '@filigran/design-system';
import { plural } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { FindingStaleTest } from '../findings-table-utils';
import { TooltipHint } from '../../../components/shared/tooltip-hint';
import { EmptyValue } from '../../../components/ui/empty-value';
import { formatDate } from '../../../utils';

const lastTestedHint = ({ since, afterDays, counts }: FindingStaleTest): string => {
  const date = formatDate(since);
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

const neverTestedHint = ({ since, afterDays, counts }: FindingStaleTest): string => {
  const date = formatDate(since);
  return counts
    ? plural(afterDays, {
      one: `Never tested, first seen on ${date}. No test for more than # day. It still counts: no validity of a test result is set in the settings.`,
      other: `Never tested, first seen on ${date}. No test for more than # days. It still counts: no validity of a test result is set in the settings.`,
    })
    : plural(afterDays, {
      one: `Never tested, first seen on ${date}. No test for more than # day, the validity of a test result set in the settings: it no longer counts.`,
      other: `Never tested, first seen on ${date}. No test for more than # days, the validity of a test result set in the settings: it no longer counts.`,
    });
};

/** Rendered inside a `TooltipHintProvider`. */
export const LastSeenCell: FunctionComponent<{ lastEvaluatedAt: string | Date | null, staleTest?: FindingStaleTest | null }> = ({ lastEvaluatedAt, staleTest }) => {
  if (staleTest == null) {
    return lastEvaluatedAt === null ? <EmptyValue /> : <span className="text-default-secondary">{formatDate(lastEvaluatedAt)}</span>;
  }
  // The server ages an expectation never tested from its first sighting.
  const neverTested = lastEvaluatedAt === null;
  const hint = neverTested ? neverTestedHint(staleTest) : lastTestedHint(staleTest);
  return (
    <TooltipHint hint={hint}>
      <Text as="span" variant="content-base" className="inline-flex min-w-0 items-center gap-1.5 text-feedback-warning-primary">
        <Icon name="clock" size={16} />
        <span className="truncate">
          {neverTested
            ? plural(staleTest.days, { one: 'First seen # day ago', other: 'First seen # days ago' })
            : plural(staleTest.days, { one: 'Last tested # day ago', other: 'Last tested # days ago' })}
        </span>
        <span className="sr-only">{hint}</span>
      </Text>
    </TooltipHint>
  );
};
