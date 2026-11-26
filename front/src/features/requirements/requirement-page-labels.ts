import { t } from '@lingui/core/macro';
import type { StakeRow } from './requirement-page-utils';

/** How a primary asset puts a requirement at stake: as one of its targets, or through the targets depending on it. */
export const stakeLinkLabel = (row: Pick<StakeRow, 'hops'>): string => (row.hops === 0
  ? t({ message: 'Direct', context: 'a primary asset a requirement targets' })
  : t`Through links`);
