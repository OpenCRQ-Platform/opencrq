import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { Button } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import type { SectionView } from '../primary-asset-page-list-search';
import { PrimaryAssetGraphCard } from '../../asset-dependencies/components/primary-asset-graph-card';
import { PrimaryToPrimaryLinksCard } from '../../asset-dependencies/components/primary-to-primary-links-card';
import { dependencyGraphViews } from '../../asset-dependencies/graph-view-options';
import { ANY_RESOURCE_TYPE } from '../../asset-dependencies/primary-to-primary-links-utils';
import { chainDistances, stepsAwayFrom } from '../primary-asset-page-utils';
import { PrimaryAssetSection, SectionGraphGrowth } from './primary-asset-section';

interface PrimaryAssetPrimariesSectionProps {
  primaryAssetId: string,
  organizationId: string,
  chain: PrimaryAssetChain,
  view: SectionView,
  onViewChange: (view: SectionView) => void,
  onLink: () => void,
  onShowBlastRadius: (assetIds: Array<string>, reach: FocusHops) => void,
}

/** The primary assets the asset depends on and those depending on it: one link away, further as the reader deepens the focus. */
export const PrimaryAssetPrimariesSection: FunctionComponent<PrimaryAssetPrimariesSectionProps> = ({
  primaryAssetId,
  organizationId,
  chain,
  view,
  onViewChange,
  onLink,
  onShowBlastRadius,
}) => {
  const [hiddenStrengths, setHiddenStrengths] = useState<Array<PrimaryToPrimaryLinkStrength>>([]);
  const [resourceType, setResourceType] = useState(ANY_RESOURCE_TYPE);
  const [hops, setHops] = useState<FocusHops>(1);
  const distances = chainDistances(chain.links, primaryAssetId);

  return (
    <PrimaryAssetSection
      title={t`Dependencies with other primary assets`}
      view={view}
      onViewChange={onViewChange}
      actions={<Button priority="secondary" onClick={onLink}><Trans>Link primary assets</Trans></Button>}
    >
      {view === 'list' && <PrimaryToPrimaryLinksCard primaryAssetId={primaryAssetId} bare />}
      {view === 'graph' && (
        <SectionGraphGrowth>
          {(growth) => (
            <PrimaryAssetGraphCard
              instanceKey="primary-asset-page:primaries"
              extraHeight={growth}
              organizationId={organizationId}
              assets={chain.assets}
              keptIds={new Set(distances.keys())}
              keepsLink={stepsAwayFrom(distances)}
              keepsViewInAddress={false}
              hiddenStrengths={hiddenStrengths}
              onHiddenStrengthsChange={setHiddenStrengths}
              resourceType={resourceType}
              onResourceTypeChange={setResourceType}
              requirementsLayer={false}
              onRequirementsLayerChange={() => undefined}
              hiddenCriteria={[]}
              onHiddenCriteriaChange={() => undefined}
              views={dependencyGraphViews('columns', () => undefined, { views: ['columns'] })}
              onShowBlastRadius={onShowBlastRadius}
              focusHops={{ value: hops, onChange: setHops }}
              focusOn={[primaryAssetId]}
              onClearFilters={() => {
                setHiddenStrengths([]);
                setResourceType(ANY_RESOURCE_TYPE);
                setHops(1);
              }}
            />
          )}
        </SectionGraphGrowth>
      )}
    </PrimaryAssetSection>
  );
};
