import { Icon, Text } from '@filigran/design-system';
import type { FunctionComponent, ReactNode } from 'react';

type NoticeTone = 'warning' | 'info';

const TONES: Record<NoticeTone, { background: string, icon: string }> = {
  warning: { background: 'var(--fds-color-feedback-warning-secondary-transparency-30)', icon: 'text-feedback-warning-primary' },
  info: { background: 'var(--fds-color-feedback-info-secondary-transparency-30)', icon: 'text-feedback-info-primary' },
};

interface ReviewNoticeProps {
  children: ReactNode,
  action?: ReactNode,
  /** `warning` asks for an action, `info` states a limit nobody can act on. */
  tone?: NoticeTone,
}

export const ReviewNotice: FunctionComponent<ReviewNoticeProps> = ({ children, action, tone }) => {
  const colors = TONES[tone ?? 'warning'];
  return (
    <div
      className="flex items-center justify-between gap-4 rounded-[var(--fds-radius-sm)] px-4 py-3"
      style={{ background: colors.background }}
    >
      <Text as="span" variant="content-compact" className="flex items-center gap-2.5">
        <Icon name={tone === 'info' ? 'info' : 'triangle-alert'} size={16} className={colors.icon} />
        {children}
      </Text>
      {action}
    </div>
  );
};
