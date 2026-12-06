import { Chip } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { TooltipHint, TooltipHintProvider } from '../../../../components/shared/tooltip-hint';

/**
 * Marks a technique a layer of the control links beyond the quantum horizon: only harvest now,
 * decrypt later reads that link, and a tenant cannot unlink it.
 */
export const LayerLinkBadges: FunctionComponent<{ layerExternalIds: ReadonlyArray<string> }> = ({ layerExternalIds }) => (
  layerExternalIds.length === 0
    ? null
    : (
      <TooltipHintProvider>
        {layerExternalIds.map((layerExternalId) => (
          <TooltipHint
            key={layerExternalId}
            hint={t`Counts against harvest now, decrypt later only: the ${layerExternalId} layer keeps the data taken unreadable beyond the day a quantum computer can decrypt. A catalogue link of a layer cannot be unlinked.`}
          >
            <Chip label={t`Post-quantum · ${layerExternalId}`} />
          </TooltipHint>
        ))}
      </TooltipHintProvider>
    )
);
