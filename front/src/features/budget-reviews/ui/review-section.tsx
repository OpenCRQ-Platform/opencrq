import type { FunctionComponent, ReactNode } from 'react';
import { Text } from '@filigran/design-system';
import { SectionCard } from '../../../components/shared';

interface ReviewSectionProps {
  number: number,
  title: ReactNode,
  adornment?: ReactNode,
  action?: ReactNode,
  contentClassName?: string,
  children: ReactNode,
}

export const ReviewSection: FunctionComponent<ReviewSectionProps> = ({ number, title, adornment, action, contentClassName, children }) => (
  <SectionCard
    titleVariant="heading"
    titlePrefix={(
      <Text as="span" variant="content-compact-medium" aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-[var(--fds-color-filigran-brand-primary-transparency-55)] text-primary">
        {number}
      </Text>
    )}
    title={<span className="min-w-0">{title}</span>}
    titleAdornment={adornment}
    headerAction={action}
    contentClassName={contentClassName}
  >
    {children}
  </SectionCard>
);
