import { Paper, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactNode } from 'react';
import type { RendersUnusableLink } from '../types/capability';
import { DashboardGroup } from '../../../../components/shared';

interface RendersUnusableSectionProps {
  links: Array<RendersUnusableLink>,
  action?: ReactNode,
}

/** The control's renders-unusable links, set beside its Prevention and Detection. */
export const RendersUnusableSection: FunctionComponent<RendersUnusableSectionProps> = ({ links, action }) => {
  const hasClassical = links.some((link) => link.unusableDuration === 'classical');
  return (
    <DashboardGroup icon="lock" tone="low" title={t`Renders unusable`} action={action}>
      <Paper elevation={2} padding={16}>
        <Text as="p" variant="title-md" className="tabular-nums">{links.length}</Text>
        <Text variant="content-compact" className="text-default-secondary">
          {plural(links.length, { one: 'technique whose data stays unreadable', other: 'techniques whose data stays unreadable' })}
        </Text>
        <Text variant="content-compact" className="mt-4">
          <Trans>The attack still takes the data, but what it takes stays unreadable for as long as the encryption holds. Harvest now, decrypt later weighs that duration against how long the data stays sensitive.</Trans>
        </Text>
        {hasClassical && (
          <Text variant="content-compact" className="mt-2 text-default-secondary">
            <Trans>For every other outcome, a link that holds until a quantum computer can decrypt counts as a block, so Prevention lists it too.</Trans>
          </Text>
        )}
      </Paper>
    </DashboardGroup>
  );
};
