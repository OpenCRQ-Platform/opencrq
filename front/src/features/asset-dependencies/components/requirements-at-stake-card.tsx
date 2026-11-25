import { Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { SectionCard } from '../../../components';
import { downstreamImpact } from '../downstream-impact-utils';
import { requirementsAtStake } from '../primary-asset-graph-utils';
import { usePrimaryAssetChain } from '../use-primary-asset-chain';
import { RequirementsAtStakeList } from './requirements-at-stake-list';

interface RequirementsAtStakeCardProps {
  primaryAssetId: string,
  organizationId: string,
}

export const RequirementsAtStakeCard: FunctionComponent<RequirementsAtStakeCardProps> = ({ primaryAssetId, organizationId }) => {
  const chain = usePrimaryAssetChain(organizationId);
  if (chain === null) {
    return (
      <SectionCard title={t`Requirements at stake`}>
        <div className="flex justify-center p-6"><Spinner /></div>
      </SectionCard>
    );
  }
  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  return (
    <SectionCard title={t`Requirements at stake`}>
      <RequirementsAtStakeList
        entries={requirementsAtStake(chain.model, primaryAssetId)}
        nameOf={(assetId) => names.get(assetId) ?? ''}
        brokenBy={chain.brokenBy}
        organizationId={organizationId}
        hits={downstreamImpact(chain.links, primaryAssetId)}
      />
    </SectionCard>
  );
};
