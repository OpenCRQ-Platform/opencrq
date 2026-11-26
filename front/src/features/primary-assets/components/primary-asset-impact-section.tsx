import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { SectionView } from '../primary-asset-page-list-search';
import { BlastRadiusCard } from '../../asset-dependencies/components/blast-radius-card';
import { DownstreamImpactCard } from '../../asset-dependencies/components/downstream-impact-card';
import { scenarioFailing } from '../../asset-dependencies/blast-scenario-utils';
import { PrimaryAssetSection, SectionGraphGrowth } from './primary-asset-section';

interface PrimaryAssetImpactSectionProps {
  primaryAssetId: string,
  organizationId: string,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
  /** The assets failing in the blast radius, from the address; the page's own asset when empty. */
  failing: ReadonlyArray<string>,
  reach: FocusHops,
  onFailingChange: (failing: Array<string>) => void,
}

/** What stops with the asset: the primary assets depending on it at any distance, and their blast radius. */
export const PrimaryAssetImpactSection: FunctionComponent<PrimaryAssetImpactSectionProps> = ({
  primaryAssetId,
  organizationId,
  view,
  onViewChange,
  failing,
  reach,
  onFailingChange,
}) => (
  <PrimaryAssetSection title={t`If this asset stops`} view={view} onViewChange={onViewChange}>
    {view === 'list' && <DownstreamImpactCard assetId={primaryAssetId} organizationId={organizationId} bare />}
    {view === 'graph' && (
      <SectionGraphGrowth>
        {(growth) => (
          <BlastRadiusCard
            instanceKey="primary-asset-page:impact"
            extraHeight={growth}
            organizationId={organizationId}
            keepsViewInAddress={false}
            failingIds={scenarioFailing(failing, primaryAssetId)}
            reach={reach}
            onFailingIdsChange={onFailingChange}
            onLeave={() => onViewChange('list')}
            previousViewLabel={t`List view`}
          />
        )}
      </SectionGraphGrowth>
    )}
  </PrimaryAssetSection>
);
