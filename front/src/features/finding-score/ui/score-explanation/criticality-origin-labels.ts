import { t } from '@lingui/core/macro';
import type { FindingScoreBreakdown } from '../finding-score-section';
import { assetNameText, formatList } from '../../../../utils';
import { getConnectorNameBySource } from '../../../integrations';
import { derivedOriginsLabel } from '../../../supporting-assets/derived-criticality-labels';
import { securityCriterionLabel } from '../../../primary-assets/primary-asset-fields-labels';
import { criticalityLabel } from '../column-vocabulary';

type PotentialImpactColumn = FindingScoreBreakdown['columns']['potentialImpact'];

/** What follows the criticality in the sentence: the vector impact it multiplies, or its absence. */
export type CriticalitySentenceEnd = 'none' | 'noVector' | 'timesVector';

/** The sentence naming where the retained criticality comes from, for a known criticality only. */
export const criticalityOriginSentence = (column: PotentialImpactColumn, end: CriticalitySentenceEnd): string => {
  const criticality = criticalityLabel(column.criticality);
  const origin = column.criticalityOrigin;
  switch (origin.kind) {
    case 'derived': {
      const criterion = securityCriterionLabel(origin.criterion);
      const primaryAssets = derivedOriginsLabel(origin.origins);
      if (end === 'noVector') {
        return t`Criticality ${criticality}, derived from the ${criterion} need of ${primaryAssets}; no vector was published.`;
      }
      return end === 'timesVector'
        ? t`Criticality ${criticality}, derived from the ${criterion} need of ${primaryAssets}, times the vector impact.`
        : t`Criticality ${criticality}, derived from the ${criterion} need of ${primaryAssets}.`;
    }
    case 'manual':
      if (end === 'noVector') {
        return t`Criticality ${criticality}, saved by hand on the asset; no vector was published.`;
      }
      return end === 'timesVector'
        ? t`Criticality ${criticality}, saved by hand on the asset, times the vector impact.`
        : t`Criticality ${criticality}, saved by hand on the asset.`;
    case 'connector': {
      const connectors = formatList(origin.sources.map((source) => getConnectorNameBySource(source) ?? source));
      if (end === 'noVector') {
        return t`Criticality ${criticality}, as reported by ${connectors}; no vector was published.`;
      }
      return end === 'timesVector'
        ? t`Criticality ${criticality}, as reported by ${connectors}, times the vector impact.`
        : t`Criticality ${criticality}, as reported by ${connectors}.`;
    }
    case 'identity': {
      const identity = origin.identity === null ? t`an identity` : assetNameText(origin.identity, t`Unnamed asset`);
      if (end === 'noVector') {
        return t`Criticality ${criticality}, lifted by ${identity}, the identity that primarily uses this device; no vector was published.`;
      }
      return end === 'timesVector'
        ? t`Criticality ${criticality}, lifted by ${identity}, the identity that primarily uses this device, times the vector impact.`
        : t`Criticality ${criticality}, lifted by ${identity}, the identity that primarily uses this device.`;
    }
    case 'unknown':
      if (end === 'noVector') {
        return t`Criticality ${criticality}, as declared on the asset; no vector was published.`;
      }
      return end === 'timesVector'
        ? t`Criticality ${criticality}, as declared on the asset, times the vector impact.`
        : t`Criticality ${criticality}, as declared on the asset.`;
  }
};
