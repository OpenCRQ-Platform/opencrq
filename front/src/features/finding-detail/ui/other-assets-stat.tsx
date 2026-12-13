import { HeroStat } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent, ReactElement } from 'react';
import { isOpenableCount } from '../../../components/shared';
import { formatNumber } from '../../../utils/format-number';

export interface OtherAssetsCounts {
  impactedAssetCount: number,
  /** Null for a definition no test passes: a vulnerability or a misconfiguration. */
  passedAssetCount: number | null,
}

interface OtherAssetsStatProps {
  counts: OtherAssetsCounts,
  /** The unique finding the counts are read from, opened when one of them names an asset. */
  link: ReactElement | null,
}

/** The other assets holding the finding's definition: those it fails or stands on, and those it passes for an expectation. */
export const OtherAssetsStat: FunctionComponent<OtherAssetsStatProps> = ({ counts: { impactedAssetCount, passedAssetCount }, link }) => {
  const label = passedAssetCount === null
    ? plural(impactedAssetCount, { one: 'other impacted asset', other: 'other impacted assets' })
    : t`${plural(impactedAssetCount, { one: 'other failing asset', other: 'other failing assets' })} · ${plural(passedAssetCount, { one: '# pass', other: '# pass' })}`;
  const value = formatNumber(impactedAssetCount);
  if (link === null || !isOpenableCount(impactedAssetCount + (passedAssetCount ?? 0))) {
    return <HeroStat icon="layers" value={value} label={label} />;
  }
  return <HeroStat asChild icon="layers" value={value} label={label}>{link}</HeroStat>;
};
