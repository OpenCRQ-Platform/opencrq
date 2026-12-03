import { t } from '@lingui/core/macro';
import type { AssetCriticality } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { Icon } from '@filigran/design-system';
import { getAssetCriticalityLabel } from '../../../utils';
import { criticalityRingProperty } from '../dependency-graph-utils';

/** A pill that takes its size from the `Text` it stands in: it is never a `Text` itself, so it can sit in one. */
export const CriticalityBandPill: FunctionComponent<{ criticality: AssetCriticality, lifted: boolean }> = ({ criticality, lifted }) => {
  const ink = `var(${criticalityRingProperty(criticality)})`;
  const band = getAssetCriticalityLabel(criticality);
  // eslint-disable-next-line lingui/no-unlocalized-strings -- CSS colour mix, not copy
  const tint = `color-mix(in srgb, ${ink} 20%, transparent)`;
  return (
    <span
      className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-full px-[7px] font-semibold"
      style={{ color: ink, backgroundColor: tint }}
    >
      <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: ink }} />
      <span aria-hidden={lifted}>{band}</span>
      {lifted && <Icon name="arrow-up" size={16} />}
      {lifted && <span className="sr-only">{t`${band}, given by the assigned user`}</span>}
    </span>
  );
};
