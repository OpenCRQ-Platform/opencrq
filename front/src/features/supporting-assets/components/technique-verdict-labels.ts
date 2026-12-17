import type { Chip } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import type { ExpectationType, TechniquePertinence, TechniqueVerdict } from '@app/module/client';
import type { ComponentProps } from 'react';
import type { FeedbackFamily } from '../../finding-score';
import type { TestTally } from './technique-tests-utils';
import type { TestStatus, TileVerdict } from './technique-verdict-utils';

type ChipSeverity = NonNullable<ComponentProps<typeof Chip>['severity']>;

export const verdictLabel = (verdict: TechniqueVerdict): string => {
  switch (verdict) {
    case 'out_of_category': return t({ message: 'Out of category', context: 'technique verdict' });
    case 'held': return t({ message: 'Held', context: 'technique verdict' });
    case 'exposed': return t({ message: 'Exposed', context: 'technique verdict' });
    case 'open_untested': return t({ message: 'Open, untested', context: 'technique verdict' });
    case 'not_held': return t({ message: 'Not held', context: 'technique verdict' });
    case 'not_assessed': return t({ message: 'Not assessed', context: 'technique verdict' });
  }
};

export const tileSubtitle = (verdict: TileVerdict): string => {
  switch (verdict) {
    case 'exposed': return t`opened by a vulnerability, a misconfiguration or a failed compliance check, neither prevented nor detected`;
    case 'open_untested': return t`opened by a vulnerability, a misconfiguration or a failed compliance check, never tested here`;
    case 'not_held': return t`tested, neither prevented nor detected`;
    case 'held': return t`tested, every prevention or every detection test held`;
    case 'not_assessed': return t`carried by the category, no finding and no test here`;
  }
};

export const verdictFamily = (verdict: TechniqueVerdict): FeedbackFamily | null => {
  switch (verdict) {
    case 'exposed': return 'error';
    case 'not_held': return 'warning';
    case 'open_untested': return 'alert';
    case 'held': return 'success';
    case 'not_assessed': return 'info';
    case 'out_of_category': return null;
  }
};

export const testStatusLabel = (type: ExpectationType, status: TestStatus): string => {
  if (type === 'prevention') {
    switch (status) {
      case 'held': return t`Prevented`;
      case 'partial': return t`Partially prevented`;
      case 'not_held': return t`Not prevented`;
    }
  }
  switch (status) {
    case 'held': return t`Detected`;
    case 'partial': return t`Partially detected`;
    case 'not_held': return t`Not detected`;
  }
};

export const testStatusTallyText = (type: ExpectationType, status: TestStatus, { held, total }: TestTally): string => {
  if (type === 'prevention') {
    switch (status) {
      case 'held': return t`Prevented ${held}/${total}`;
      case 'partial': return t`Partially prevented ${held}/${total}`;
      case 'not_held': return t`Not prevented ${held}/${total}`;
    }
  }
  switch (status) {
    case 'held': return t`Detected ${held}/${total}`;
    case 'partial': return t`Partially detected ${held}/${total}`;
    case 'not_held': return t`Not detected ${held}/${total}`;
  }
};

export const VERDICT_CHIP_SEVERITY: Record<TechniqueVerdict, ChipSeverity> = {
  exposed: 'critical',
  not_held: 'high',
  open_untested: 'medium',
  held: 'low',
  not_assessed: 'info',
  out_of_category: 'neutral',
};

/** Names the category beside the blue swatch: its hue reads as "carried by the category", not as a result. */
export const hiddenByClearanceLabel = (count: number): string => plural(count, { one: '# hidden by your clearance', other: '# hidden by your clearance' });

export const notAssessedLegendLabel = (categoryLabel: string): string => t`Not assessed (${categoryLabel} category)`;

export const categoryCarriesLabel = (categoryLabel: string): string => t`${categoryLabel} category`;

/** Why the technique is relevant here; out of category when nothing makes it so. */
export const pertinenceLabel = (pertinence: TechniquePertinence | null, categoryLabel: string): string => {
  switch (pertinence) {
    case 'category': return categoryCarriesLabel(categoryLabel);
    case 'vulnerability': return t`Opened by a vulnerability`;
    case 'misconfiguration': return t`Opened by a misconfiguration`;
    case 'failed_expectation': return t`Opened by a failed compliance check`;
    case null: return verdictLabel('out_of_category');
  }
};

export const outOfCategoryBanner = (categoryLabel: string): string =>
  t`The ${categoryLabel} category does not carry this technique: its OpenAEV results do not count in this asset's reading.`;
