import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { Chip, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactNode } from 'react';
import type { AssetPuttingAtStake } from '../requirement-reach-utils';
import { CardField, DescriptionField, SectionCard } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTenant } from '../../../providers/tenant-provider';
import { BrokenBy } from '../../asset-dependencies/components/broken-by';
import { BrokenTag } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { getLinkStrengthLabel } from '../../asset-dependencies/link-strength-labels';
import { reachText, targetingWay } from '../../asset-dependencies/requirement-layer-labels';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { assetsPuttingAtStake, requirementTargets } from '../requirement-reach-utils';
import { protectedCriteria } from '../requirements-utils';

export type RequirementRow = NonNullable<inferRouterOutputs<TRPCRouter>['requirements']['getRequirement']>;

const PrimaryAssetLink: FunctionComponent<{ id: string, name: string, organizationId: string }> = ({ id, name, organizationId }) => {
  const { tenantId } = useTenant();
  return (
    <Link
      to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId"
      params={{ tenantId, organizationId, primaryAssetId: id }}
      className="font-medium text-primary hover:underline"
    >
      {name}
    </Link>
  );
};

const AssetRow: FunctionComponent<{ name: ReactNode, detail: string }> = ({ name, detail }) => (
  <li className="flex flex-col gap-0.5">
    {name}
    <span className="txt-sub-content text-default-secondary">{detail}</span>
  </li>
);

/** How an asset's outage reaches the requirement, its chain's length and weakest link when it reaches it through a dependent. */
const stakeDetail = (row: AssetPuttingAtStake, nameOf: (id: string) => string): string => {
  const reach = reachText(row.reach, nameOf);
  if (row.reach.kind === 'own' || row.weakest === null) {
    return reach;
  }
  const distance = plural(row.distance, { one: '# link', other: '# links' });
  const weakest = getLinkStrengthLabel(row.weakest);
  return t`${reach} · ${distance}, weakest ${weakest}`;
};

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
        {chain !== null && targets.length === 0 && (
          <p className="text-default-secondary"><Trans>It covers no primary asset of the risk scope.</Trans></p>
        )}
        {chain !== null && targets.length > 0 && (
          <ul aria-label={t`Targets`} className="m-0 flex list-none flex-col gap-2 p-0">
            {targets.map((target) => (
              <AssetRow
                key={target.target}
                name={<PrimaryAssetLink id={target.target} name={nameOf(target.target)} organizationId={organizationId} />}
                detail={targetingWay(target)}
              />
            ))}
          </ul>
        )}
      </SectionCard>
      <SectionCard title={t`Primary assets that put it at stake`}>
        {chain === null && spinner}
        {chain !== null && (
          <div className="flex flex-col gap-3">
            <p className="txt-sub-content text-default-secondary">
              {plural(atStake.length, {
                one: '# primary asset puts it at stake by stopping: a target, or a primary asset a target depends on.',
                other: '# primary assets put it at stake by stopping: its targets, and the primary assets they depend on.',
              })}
            </p>
            {atStake.length > 0 && (
              <ul aria-label={t`Primary assets that put it at stake`} className="m-0 flex list-none flex-col gap-2 p-0">
                {atStake.map((row) => (
                  <AssetRow
                    key={row.assetId}
                    name={<PrimaryAssetLink id={row.assetId} name={nameOf(row.assetId)} organizationId={organizationId} />}
                    detail={stakeDetail(row, nameOf)}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </SectionCard>
    </div>
  );
};
