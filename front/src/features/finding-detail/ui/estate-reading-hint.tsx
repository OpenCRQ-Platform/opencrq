import { Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { TooltipHint, TooltipHintProvider } from '../../../components/shared';

const estateReadingHint = (): string =>
  t`Counts the latest result of every security platform that tested this technique across the estate, whatever its age, as the CVE finding's controls tab does.`;

/** A label of the estate's reading, saying on hover what it counts. */
export const EstateReadingLabel: FunctionComponent<{ label: string }> = ({ label }) => (
  <TooltipHintProvider>
    <TooltipHint hint={estateReadingHint()}>
      <span tabIndex={0} className="cursor-help underline decoration-dotted underline-offset-4">{label}</span>
    </TooltipHint>
  </TooltipHintProvider>
);

/** The same hint beside a caption that is a plain string. */
export const EstateReadingInfo: FunctionComponent = () => (
  <TooltipHintProvider>
    <TooltipHint hint={estateReadingHint()}>
      <button type="button" aria-label={estateReadingHint()} className="inline-flex cursor-help text-default-secondary">
        <Icon name="info" size={16} aria-hidden />
      </button>
    </TooltipHint>
  </TooltipHintProvider>
);
