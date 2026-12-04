import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';

interface DescribedOptionProps {
  label: string,
  description: string,
}

/** An option row of a category or subcategory picker: the label, then its meaning, wrapped in full (never clipped). */
export const DescribedOption: FunctionComponent<DescribedOptionProps> = ({ label, description }) => (
  <span className="flex min-w-0 flex-col py-1">
    <span>{label}</span>
    {description !== '' && <Text as="span" variant="content-compact" className="whitespace-normal break-words text-default-secondary">{description}</Text>}
  </span>
);
