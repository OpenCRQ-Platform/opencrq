import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';

export interface SelectionPreviewProps {
  /** The nodes selected, in the order they were picked. */
  options: ReadonlyArray<{ id: string, label: string }>,
  /** The one whose details the panel shows. */
  value: string,
  onChange: (id: string) => void,
}

/** The head of a details panel over several selected nodes: how many, and which one the panel shows. */
export const SelectionPreview: FunctionComponent<SelectionPreviewProps> = ({ options, value, onChange }) => {
  const count = options.length;
  return (
    <div className="flex items-center gap-2 border-0 border-b border-solid border-elevation-subtle-soft p-3">
      <Text as="span" variant="title-xs" className="shrink-0 text-default-primary">{plural(count, { one: '# selected', other: '# selected' })}</Text>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="min-w-0 flex-1" aria-label={t`Element shown in the panel`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};
