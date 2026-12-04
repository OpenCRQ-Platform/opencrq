import type { FunctionComponent } from 'react';
import { Icon, Text } from '@filigran/design-system';

const getInitials = (name: string): string => {
  const trimmed = name.trim();
  if (!trimmed) {
    return '?';
  }
  const words = trimmed.split(/\s+/);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
};

interface WizardSelectionCardProps {
  name: string,
  description?: string | null,
  selected: boolean,
  onClick: () => void,
  disabled?: boolean,
}

export const WizardSelectionCard: FunctionComponent<WizardSelectionCardProps> = ({
  name,
  description,
  selected,
  onClick,
  disabled,
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-all duration-150 ${
      selected
        ? 'border-filigran-brand-primary bg-filigran-brand-primary/5 ring-1 ring-filigran-brand-primary'
        : 'hover:border-filigran-brand-primary/50 hover:shadow-sm'
    } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
  >
    <Text
      as="div"
      variant="content-compact-bold"
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${
        selected ? 'bg-filigran-brand-primary/10 text-filigran-brand-primary' : 'bg-elevation-highlight text-default-secondary'
      }`}
    >
      {getInitials(name)}
    </Text>
    <div className="min-w-0 flex-1">
      <Text variant="content-compact-medium">{name}</Text>
      {description && (
        <Text variant="content-compact" className="mt-0.5 line-clamp-2 text-default-secondary">{description}</Text>
      )}
    </div>
    {selected && (
      <Icon name="check" size={16} className="shrink-0 text-filigran-brand-primary" />
    )}
  </button>
);

interface WizardSelectionGridProps<T extends { id: string, name: string, description?: string | null }> {
  items: Array<T>,
  selectedId: string | null,
  onSelect: (id: string) => void,
  disabled?: boolean,
}

export const WizardSelectionGrid = <T extends { id: string, name: string, description?: string | null }>({
  items,
  selectedId,
  onSelect,
  disabled,
}: WizardSelectionGridProps<T>) => (
  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
    {items.map((item) => (
      <WizardSelectionCard
        key={item.id}
        name={item.name}
        description={item.description}
        selected={item.id === selectedId}
        onClick={() => onSelect(item.id)}
        disabled={disabled}
      />
    ))}
  </div>
);

interface WizardMultiSelectionGridProps<T extends { id: string, name: string, description?: string | null }> {
  items: Array<T>,
  selectedIds: Array<string>,
  onToggle: (id: string) => void,
  disabled?: boolean,
}

export const WizardMultiSelectionGrid = <T extends { id: string, name: string, description?: string | null }>({
  items,
  selectedIds,
  onToggle,
  disabled,
}: WizardMultiSelectionGridProps<T>) => (
  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
    {items.map((item) => (
      <WizardSelectionCard
        key={item.id}
        name={item.name}
        description={item.description}
        selected={selectedIds.includes(item.id)}
        onClick={() => onToggle(item.id)}
        disabled={disabled}
      />
    ))}
  </div>
);
