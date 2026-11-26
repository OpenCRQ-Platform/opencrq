import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { Chip, Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent } from 'react';
import { CardField, DescriptionField, SectionCard } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { BrokenBy } from '../../asset-dependencies/components/broken-by';
import { BrokenTag } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { assetsPuttingAtStake, requirementTargets } from '../requirement-reach-utils';
import { protectedCriteria } from '../requirements-utils';
import { AssetsAtStakeTable, RequirementTargetsTable } from './requirement-asset-tables';

export type RequirementRow = NonNullable<inferRouterOutputs<TRPCRouter>['requirements']['getRequirement']>;

export const RequirementOverview: FunctionComponent<{ requirement: RequirementRow }> = ({ requirement }) => {
  const { organizationId } = requirement;
  const chain = usePrimaryAssetChain(organizationId);
  const names = new Map((chain?.assets ?? []).map((asset) => [asset.id, asset.name]));
  const nameOf = (id: string): string => names.get(id) ?? '';
  const breaking = chain?.brokenBy.get(requirement.id) ?? [];
  const targets = chain === null ? [] : requirementTargets(chain.model, requirement.id);
  const atStake = chain === null ? [] : assetsPuttingAtStake(chain.model, chain.links, chain.assets.map((asset) => asset.id), requirement.id);
  const spinner = <div className="flex justify-center p-6"><Spinner /></div>;

  return (
    <div className="grid grid-cols-2 items-start gap-6">
      <SectionCard title={t`Requirement`}>
        <CardField title={t`Interested parties`}>
          <div className="flex flex-wrap gap-2">
            {requirement.interestedParties.map((party) => <Chip key={party.id} label={party.name} />)}
          </div>
        </CardField>
        <CardField title={t`Protects`}>
          <div className="flex flex-wrap gap-2">
            {protectedCriteria(requirement).map((criterion) => <Chip key={criterion} label={securityCriterionLabel(criterion)} />)}
          </div>
        </CardField>
        <DescriptionField title={t`Description`} value={requirement.description} />
      </SectionCard>
      <SectionCard title={t`Status`}>
        {chain === null && spinner}
        {chain !== null && breaking.length === 0 && (
          <p className="text-default-secondary"><Trans>No scenario of the risk scope breaks it.</Trans></p>
        )}
        {chain !== null && breaking.length > 0 && (
          <div className="flex flex-col items-start gap-2">
            <BrokenTag />
            <BrokenBy scenarios={breaking} organizationId={organizationId} />
          </div>
        )}
        <CardField title={t`Loss drivers opened when broken`}>
          {requirement.lossDrivers.length === 0
            ? <EmptyValue />
            : (
              <div className="flex flex-wrap gap-2">
                {requirement.lossDrivers.map((driver) => <Chip key={driver.id} label={driver.name} />)}
              </div>
            )}
        </CardField>
      </SectionCard>
      <SectionCard title={t`Targets`}>
        {chain === null && spinner}
        {chain !== null && <RequirementTargetsTable targets={targets} nameOf={nameOf} organizationId={organizationId} />}
      </SectionCard>
      <SectionCard title={t`Primary assets that put it at stake`} className="col-span-2">
        {chain === null && spinner}
        {chain !== null && <AssetsAtStakeTable rows={atStake} nameOf={nameOf} organizationId={organizationId} />}
      </SectionCard>
    </div>
  );
};
