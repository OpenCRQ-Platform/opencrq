import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useTRPC } from '../../../lib';
import { DownstreamImpactCard } from './downstream-impact-card';

interface SupportingAssetImpactCardsProps {
  supportingAssetId: string,
}

/** A primary asset belongs to one risk scope and its links stay within it, so a supporting asset gets one card per scope it serves. */
export const SupportingAssetImpactCards: FunctionComponent<SupportingAssetImpactCardsProps> = ({ supportingAssetId }) => {
  const trpc = useTRPC();
  const { data: links } = useQuery(trpc.assetDependencies.getSupportToPrimaryLinksBySupportingAssetId.queryOptions({ supportingAssetId }));
  const scopes = new Map<string, { name: string, primaryAssetIds: Array<string> }>();
  const directRoles = new Map((links ?? []).map((link) => [link.primaryAssetId, link.roles]));
  for (const link of links ?? []) {
    if (link.organizationId === null) {
      continue;
    }
    const scope = scopes.get(link.organizationId) ?? { name: link.organizationName ?? '', primaryAssetIds: [] };
    if (!scope.primaryAssetIds.includes(link.primaryAssetId)) {
      scope.primaryAssetIds.push(link.primaryAssetId);
    }
    scopes.set(link.organizationId, scope);
  }
  return [...scopes].map(([organizationId, { name, primaryAssetIds }]) => (
    <DownstreamImpactCard
      key={organizationId}
      assetId={supportingAssetId}
      organizationId={organizationId}
      directPrimaryAssetIds={primaryAssetIds}
      directRoles={directRoles}
      title={scopes.size > 1 ? t`If this asset stops, in ${name}` : undefined}
      requirementsTitle={scopes.size > 1 ? t`Requirements at stake, in ${name}` : undefined}
    />
  ));
};
