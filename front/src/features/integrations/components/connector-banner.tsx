import { Icon } from '@filigran/design-system';
import type { FunctionComponent, ReactNode } from 'react';
import { cn } from '../../../utils';

export type ConnectorBannerSeverity = 'warning' | 'error';

const ICON_COLOR: Record<ConnectorBannerSeverity, string> = {
  warning: 'text-feedback-warning-primary',
  error: 'text-feedback-error-primary',
};

/**
 * The page-level notice of a connector, rendered between the header and the tabs so it reaches every
 * tab. Reserved for a fact that makes the page's controls pointless until someone acts on it
 * elsewhere: anything the operator can simply read belongs in a card.
 */
export const ConnectorBanner: FunctionComponent<{
  severity: ConnectorBannerSeverity,
  title?: ReactNode,
  children: ReactNode,
}> = ({ severity, title, children }) => (
  <div
    className="flex items-start gap-2.5 rounded-[var(--fds-radius-sm)] px-5 py-3"
    style={{ background: `var(--fds-color-feedback-${severity}-secondary-transparency-30)` }}
  >
    <Icon name="triangle-alert" size={20} className={cn('mt-0.5', ICON_COLOR[severity])} />
    <div className="font-content-base text-content-base">
      {title !== undefined && <p className="font-semibold">{title}</p>}
      <div>{children}</div>
    </div>
  </div>
);
