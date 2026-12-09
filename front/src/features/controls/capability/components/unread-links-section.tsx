import { Paper, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import type { UnreadLink } from '../types/capability';
import { DashboardGroup } from '../../../../components/shared';
import { EffectBadge } from '../ui/function-badge';
import { unreadLinkCounts } from '../utils/link-effect-utils';

/** The control's links that act once the technique has run, set beside its Prevention and Detection. */
export const UnreadLinksSection: FunctionComponent<{ links: Array<UnreadLink> }> = ({ links }) => (
  <DashboardGroup icon="rotate-ccw" tone="low" title={t`After the attack`}>
    <Paper elevation={2} padding={16}>
      <div className="flex flex-col gap-2">
        {unreadLinkCounts(links).map(({ effect, count }) => (
          <div key={effect} className="flex items-center gap-2">
            <EffectBadge effect={effect} />
            <Text variant="content-compact" className="tabular-nums text-default-secondary">
              {plural(count, { one: '# technique', other: '# techniques' })}
            </Text>
          </div>
        ))}
      </div>
      <Text variant="content-compact" className="mt-4 text-default-secondary">
        <Trans>These links act once the technique has run. No figure reads them yet.</Trans>
      </Text>
    </Paper>
  </DashboardGroup>
);
