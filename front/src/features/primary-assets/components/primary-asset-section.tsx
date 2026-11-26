import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { List, Network } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useId } from 'react';
import type { IconButtonGroupItem } from '../../../components/ui/icon-button-group';
import type { SectionView } from '../primary-asset-page-list-search';
import { IconButtonGroup } from '../../../components/ui/icon-button-group';

interface PrimaryAssetSectionProps {
  title: string,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
  /** Beside the view switch: what the section lets the reader change. */
  actions?: ReactNode,
  children: ReactNode,
}

/** One concern of the primary asset page, read as a list or as a graph of that concern alone. */
export const PrimaryAssetSection: FunctionComponent<PrimaryAssetSectionProps> = ({ title, view, onViewChange, actions, children }) => {
  const titleId = useId();
  const viewItems: Array<IconButtonGroupItem<SectionView>> = [
    { value: 'list', icon: <List className="h-4 w-4" />, tooltip: t`List view` },
    { value: 'graph', icon: <Network className="h-4 w-4" />, tooltip: t`Graph view` },
  ];
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <div className="flex min-h-9 items-center justify-between gap-4">
        <Text variant="title-md" as="h2" id={titleId} className="m-0">{title}</Text>
        <div className="flex items-center gap-3">
          {actions}
          <IconButtonGroup items={viewItems} value={view} onChange={onViewChange} />
        </div>
      </div>
      {children}
    </section>
  );
};
