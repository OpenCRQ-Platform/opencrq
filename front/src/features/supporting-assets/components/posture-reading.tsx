import { i18n } from '@lingui/core';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { SeverityBand } from '@app/module/client';
import { SEVERITY_BANDS } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { CompactCount } from '../../../components/shared';
import { formatPosturePoints } from './crq-posture-utils';

export const worstHiddenLabel = (): string => t`Worst finding hidden by your clearance`;

interface PostureReadingProps {
  /** Null when the reader's markings hide the worst finding. */
  name: string | null,
  exploitability: number,
  countsByBand: Record<SeverityBand, number>,
  tailPoints: number,
}

export const PostureReading: FunctionComponent<PostureReadingProps> = ({ name, exploitability, countsByBand, tailPoints }) => {
  const at = i18n.locale || 'en';
  const total = SEVERITY_BANDS.reduce((sum, band) => sum + countsByBand[band], 0);
  if (exploitability >= 100) {
    return name === null
      ? <Trans>Set by a finding hidden by your clearance, the worst of <CompactCount value={total} /> applicable findings, which alone takes the whole posture.</Trans>
      : <Trans>Set by {name}, the worst of <CompactCount value={total} /> applicable findings, which alone takes the whole posture.</Trans>;
  }
  if (total === 1) {
    return name === null
      ? <Trans>Set by a finding hidden by your clearance, the only applicable finding.</Trans>
      : <Trans>Set by {name}, the only applicable finding.</Trans>;
  }
  const tail = formatPosturePoints(tailPoints, at);
  return name === null
    ? <Trans>Set by a finding hidden by your clearance, the worst of <CompactCount value={total} /> applicable findings. Their number takes {tail} more points.</Trans>
    : <Trans>Set by {name}, the worst of <CompactCount value={total} /> applicable findings. Their number takes {tail} more points.</Trans>;
};
