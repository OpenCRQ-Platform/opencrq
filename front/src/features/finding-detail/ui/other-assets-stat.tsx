import { HeroStat } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { FunctionComponent, ReactElement } from 'react';
import { isOpenableCount } from '../../../components/shared';
import { formatNumber } from '../../../utils/format-number';

interface OtherAssetsCounts {
  impactedAssetCount: number,
  /** Null for a definition no test passes: a vulnerability or a misconfiguration. */
  passedAssetCount: number | null,
}

interface OtherAssetsStatProps {
  counts: OtherAssetsCounts,
  /** The unique finding the counts are read from, opened when one of them names an asset. */
  link: ReactElement | null,
}

/** Follows the figure the stat prints: the other assets an expectation failed on, then those it passed on. */
const expectationLabel = (failed: number, passed: number): string =>
  t`${plural(failed, { one: 'other failed asset', other: 'other failed assets' })} · ${plural(passed, { one: '# passed', other: '# passed' })}`;

/** The other assets holding the finding's definition: those it fails or stands on, and those it passes for an attack simulation or a compliance check. */
export const OtherAssetsStat: FunctionComponent<OtherAssetsStatProps> = ({ counts: { impactedAssetCount, passedAssetCount }, link }) => {
  const label = passedAssetCount === null
    ? plural(impactedAssetCount, { one: 'other impacted asset', other: 'other impacted assets' })
    : expectationLabel(impactedAssetCount, passedAssetCount);
  const value = formatNumber(impactedAssetCount);
  if (link === null || !isOpenableCount(impactedAssetCount + (passedAssetCount ?? 0))) {
    return <HeroStat icon="layers" value={value} label={label} />;
  }
  return <HeroStat asChild icon="layers" value={value} label={label}>{link}</HeroStat>;
};
