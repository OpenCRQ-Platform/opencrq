import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';

export const LegendSwatch: FunctionComponent<{ color: string, dashed: boolean, label: string }> = ({ color, dashed, label }) => (
  <Text as="span" variant="content-compact" className="inline-flex items-center gap-2 text-default-secondary">
    <span
      aria-hidden="true"
      className="inline-block w-4"
      style={{ borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}` }}
    />
    {label}
  </Text>
);
