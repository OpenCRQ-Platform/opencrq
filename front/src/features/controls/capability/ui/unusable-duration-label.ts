import { t } from '@lingui/core/macro';
import type { UnusableDuration } from '@app/module/client';

/** How long the data a renders-unusable link protects stays unreadable. */
export const unusableDurationLabel = (duration: UnusableDuration): string =>
  (duration === 'classical'
    ? t`Until a quantum computer can decrypt`
    : t`Beyond the day a quantum computer can decrypt`);
