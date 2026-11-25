import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { plural, t } from '@lingui/core/macro';
import { formatList } from '../../utils/format-list';

export const getLinkStrengthLabel = (strength: PrimaryToPrimaryLinkStrength): string => {
  const labels: Record<PrimaryToPrimaryLinkStrength, string> = {
    critical: t({ message: 'Critical', context: 'strength of a dependency' }),
    important: t({ message: 'Important', context: 'strength of a dependency' }),
    minor: t({ message: 'Minor', context: 'strength of a dependency' }),
    unknown: t({ message: 'Unknown', context: 'strength of a dependency' }),
  };
  return labels[strength];
};

export const criticalImportantLabel = (counts: { critical: number, important: number }): string => {
  const criticalLabel = getLinkStrengthLabel('critical');
  const importantLabel = getLinkStrengthLabel('important');
  const { critical, important } = counts;
  return t`${critical} (${criticalLabel}), ${important} (${importantLabel})`;
};

export const thresholdLabel = (shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>): string => formatList(shown.map(getLinkStrengthLabel));

export const takesDownLabel = (count: number, shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>): string => {
  const threshold = thresholdLabel(shown);
  return plural(count, {
    one: `Takes down # primary asset if it fails, through ${threshold} links`,
    other: `Takes down # primary assets if it fails, through ${threshold} links`,
  });
};
