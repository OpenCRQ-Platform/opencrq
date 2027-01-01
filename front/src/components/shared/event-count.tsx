import { Text } from '@filigran/design-system';
import { plural } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { formatCompactCount } from '../../utils/format-currency';
import { formatNumber } from '../../utils/format-number';
import { CutText } from './cut-text';
import { TooltipHintProvider } from './tooltip-hint';

const eventCountLabel = (count: number, figure: string): string =>
  plural(count, { one: `${figure} event`, other: `${figure} events` });

/**
 * The number of events above an Events list, compact from a thousand ("1.2K events") with the exact
 * figure in the shared tooltip on hover and focus. Below it the count is exact already and gets no tooltip.
 */
export const EventCount: FunctionComponent<{ count: number }> = ({ count }) => {
  const exact = eventCountLabel(count, formatNumber(count));
  const compact = eventCountLabel(count, formatCompactCount(count));
  return (
    <Text as="span" variant="content-compact" className="text-default-secondary">
      {compact === exact
        ? exact
        : <TooltipHintProvider><CutText value={exact} focusable>{compact}</CutText></TooltipHintProvider>}
    </Text>
  );
};
