import { Button, IconButton } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { ChevronRight, ExternalLink } from 'lucide-react';
import type { FunctionComponent } from 'react';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import { useTenant } from '../../../providers/tenant-provider';
import { CloseButton, Panel, SECTION_RULE } from './primary-asset-graph-panels';

interface SupportingAssetOpenPanelProps {
  id: string,
  name: string,
  /** Over several selected nodes, which one this panel shows. */
  preview?: SelectionPreviewProps,
  onClose: () => void,
}

/** A supporting asset a graph draws without its dependency model: what is known of it from its list, and the ways to open it. */
export const SupportingAssetOpenPanel: FunctionComponent<SupportingAssetOpenPanelProps> = ({ id, name, preview, onClose }) => {
  const { tenantId } = useTenant();
  return (
    <Panel label={t`Selected asset`} preview={preview}>
      <div className="flex items-start gap-2 p-3.5">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="txt-sub-content text-default-secondary"><Trans>Supporting asset</Trans></span>
          <span className="break-words txt-subtitle text-default-primary">{name}</span>
        </span>
        <CloseButton onClose={onClose} />
      </div>
      <div className="flex items-center gap-2 px-3.5 py-3" style={{ borderTop: SECTION_RULE }}>
        <Button asChild priority="primary" className="min-w-0 flex-1">
          <Link to="/$tenantId/{-$organizationId}/assets/$supportingAssetId" params={{ tenantId, supportingAssetId: id }}>
            <Trans>Open the asset</Trans>
            <ChevronRight className="size-3.5" aria-hidden />
          </Link>
        </Button>
        <IconButton asChild priority="secondary" aria-label={t`Open in a new tab`} icon={<ExternalLink className="size-4" aria-hidden />}>
          <Link to="/$tenantId/{-$organizationId}/assets/$supportingAssetId" params={{ tenantId, supportingAssetId: id }} target="_blank" rel="noopener noreferrer" />
        </IconButton>
      </div>
    </Panel>
  );
};
