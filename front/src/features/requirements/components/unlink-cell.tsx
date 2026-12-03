import { Icon, IconButton } from '@filigran/design-system';
import type { FunctionComponent } from 'react';
import { TooltipHint } from '../../../components/shared';

interface UnlinkCellProps {
  label: string,
  /** Why the link cannot go: shown in place of the label, and the button stays disabled. */
  blockedReason?: string,
  pending: boolean,
  onUnlink: () => void,
}

/** The last cell of a row a section can unlink, kept from opening the row. */
export const UnlinkCell: FunctionComponent<UnlinkCellProps> = ({ label, blockedReason, pending, onUnlink }) => (
  <div className="flex justify-end" onClick={(event) => event.stopPropagation()}>
    <TooltipHint hint={blockedReason ?? label}>
      <span className="inline-flex">
        <IconButton
          priority="tertiary"
          size="sm"
          icon={<Icon name="unlink" size={16} />}
          aria-label={label}
          disabled={blockedReason !== undefined || pending}
          onClick={(event) => {
            event.stopPropagation();
            onUnlink();
          }}
        />
      </span>
    </TooltipHint>
  </div>
);
