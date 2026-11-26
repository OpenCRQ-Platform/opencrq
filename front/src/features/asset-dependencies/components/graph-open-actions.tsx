import { t } from '@lingui/core/macro';
import { useNavigate } from '@tanstack/react-router';
import { ArrowUpRight, ExternalLink } from 'lucide-react';
import type { ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { AssetPageKind } from '../hooks/use-asset-pages';
import { useTenant } from '../../../providers/tenant-provider';
import { useAssetPages } from '../hooks/use-asset-pages';

interface OpenRecordActionsInput {
  /** Whether the record is an asset or a requirement: the first entry is named after it. */
  record: 'asset' | 'requirement',
  open: () => void,
  openInNewTab: () => void,
  /** Why the record cannot be opened from here, which greys both entries. */
  disabledReason?: string,
}

/** The two ways to open a record, in the same words and order on every graph, in the menu of a right click as in the panel. */
export const openRecordActions = ({ record, open, openInNewTab, disabledReason }: OpenRecordActionsInput): Array<ColumnGraphNodeAction> => [
  {
    id: 'open',
    label: record === 'asset' ? t`Open the asset` : t`Open the requirement`,
    icon: <ArrowUpRight className="size-4" />,
    onSelect: open,
    disabledReason,
  },
  {
    id: 'open-in-new-tab',
    label: t`Open in a new tab`,
    icon: <ExternalLink className="size-4" />,
    onSelect: openInNewTab,
    disabledReason,
  },
];

/** `openRecordActions` for an asset drawn on any graph: its page is found from its id, a primary asset's under its own risk scope. */
export const useOpenAssetActions = (): ((kind: AssetPageKind, id: string, disabledReason?: string) => Array<ColumnGraphNodeAction>) => {
  const pages = useAssetPages();
  return (kind, id, disabledReason) => openRecordActions({
    record: 'asset',
    open: () => pages.openAsset(kind, id),
    openInNewTab: () => pages.openAssetInNewTab(kind, id),
    disabledReason,
  });
};

/** `openRecordActions` for a requirement of a risk scope. */
export const useOpenRequirementActions = (): ((organizationId: string, id: string) => Array<ColumnGraphNodeAction>) => {
  const pages = useAssetPages();
  return (organizationId, id) => openRecordActions({
    record: 'requirement',
    open: () => pages.openRequirement(organizationId, id),
    openInNewTab: () => pages.openRequirementInNewTab(organizationId, id),
  });
};

/** The risk scenario nodes of a graph open their own page, with no new tab entry: they are not records the panel opens in place. */
export const useOpenScenarioActions = (): ((organizationId: string, id: string) => Array<ColumnGraphNodeAction>) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  return (organizationId, riskScenarioId) => [{
    id: 'open',
    label: t`Open the risk scenario`,
    icon: <ArrowUpRight className="size-4" />,
    onSelect: () => {
      void navigate({ to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId', params: { tenantId, organizationId, riskScenarioId } });
    },
  }];
};
