import type { FunctionComponent, ReactNode } from 'react';
import { Text } from '@filigran/design-system';
import { EmptyValue } from '../ui/empty-value';
import { ExpandableText } from '../ui/expandable-text';
import { cn } from '../../utils/cn';
import { EMPTY_VALUE } from '../../utils/empty-value';

interface BaseFieldProps {
  /** A rule-resolved value's label carries a `MetricInfo` explaining the rule; a plain string otherwise. */
  title: ReactNode,
  className?: string,
}

interface CardFieldProps extends BaseFieldProps {
  children: ReactNode,
}

export const CardField: FunctionComponent<CardFieldProps> = ({ title, children, className }) => (
  <div className={className}>
    <Text variant="content-compact" className="text-default-secondary">{title}</Text>
    <div className="mt-1">
      {children}
    </div>
  </div>
);

interface InfoFieldProps extends BaseFieldProps {
  value: string | null | undefined,
}

/** `min-w-0` lets a grid or flex cell shrink below its longest word, so `break-words` can wrap a long URL inside the card. */
export const InfoField: FunctionComponent<InfoFieldProps> = ({ title, value, className }) => (
  <CardField title={title} className={cn('min-w-0', className)}>
    <p className="break-words">{value ?? <EmptyValue />}</p>
  </CardField>
);

interface DescriptionFieldProps extends InfoFieldProps {
  lineClamp?: number,
}

export const DescriptionField: FunctionComponent<DescriptionFieldProps> = ({ title, value, className, lineClamp }) => (
  <CardField title={title} className={cn('min-w-0', className)}>
    <ExpandableText lineClamp={lineClamp} text={value ?? EMPTY_VALUE} />
  </CardField>
);
