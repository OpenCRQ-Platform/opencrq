import { Trans } from '@lingui/react/macro';
import type { ReactNode } from 'react';
import { Text } from '@filigran/design-system';
import type { CapabilityDetail } from '../types/capability';
import type { NamedRungs } from '../utils/named-rungs-utils';
import { splitFirstSentence } from '../utils/first-sentence';
import { strengthLabel } from './strength-label';

/** A label opening with the rung's own name, which the tooltip already prints in bold. */
const withoutRungName = (label: string, rungName: string): string => {
  const prefix = `${rungName}:`;
  if (!label.startsWith(prefix)) {
    return label;
  }
  const rest = label.slice(prefix.length).trimStart();
  return `${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
};

/** What each strength rung demands of one control, for the tooltip beside the strength question. */
export const strengthInfo = (rungs: CapabilityDetail['rungs'], named: NamedRungs | null): ReactNode => [
  <span key="cumulative"><Trans>Each level includes the ones below it.</Trans></span>,
  ...rungs.map((rung) => {
    const rungName = strengthLabel(rung.rung, named);
    const { first, rest } = splitFirstSentence(withoutRungName(rung.label, rungName));
    return (
      <span key={rung.rung} className="flex flex-col gap-0.5">
        <span><strong>{rungName}</strong>{` ${first}`}</span>
        {rest === '' ? null : <Text as="span" variant="content-compact" className="text-default-secondary">{rest}</Text>}
      </span>
    );
  }),
];
