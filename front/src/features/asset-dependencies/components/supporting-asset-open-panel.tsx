import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import { Text } from '@filigran/design-system';
import { GraphEntityActions } from '../../../components/shared/graph-entity-panel-header';
import { SUPPORTING_ASSET_TYPE } from '../asset-entity-types';
import { CloseButton, Panel } from './primary-asset-graph-panels';

interface SupportingAssetOpenPanelProps {
  id: string,
  name: string,
  /** Over several selected nodes, which one this panel shows. */
  preview?: SelectionPreviewProps,
  onClose: () => void,
}

/** A supporting asset a graph draws without its dependency model: its name, and its type's actions. */
export const SupportingAssetOpenPanel: FunctionComponent<SupportingAssetOpenPanelProps> = ({ id, name, preview, onClose }) => (
  <Panel label={t`Selected asset`} preview={preview}>
    <div className="flex items-start gap-2 p-3.5">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Supporting asset</Trans></Text>
        <Text as="span" variant="title-sm" className="break-words text-default-primary">{name}</Text>
      </span>
      <CloseButton onClose={onClose} />
    </div>
    <GraphEntityActions node={{ id, type: SUPPORTING_ASSET_TYPE, data: undefined }} place={{ surface: 'supporting-asset-panel' }} />
  </Panel>
);
