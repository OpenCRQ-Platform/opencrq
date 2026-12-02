import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { Button, Chip } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { inferRouterOutputs } from '@trpc/server';
import { ShieldCheck } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { CardField, DescriptionField, SectionCard } from '../../../components/shared';
import { DetailHero } from '../../../components/shared/detail-hero';
import { SectionPending } from '../../../components/shared/section-pending';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useUrlListFilters } from '../../../hooks';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { useScopeScenarios } from '../../risk-scenarios/graph/use-scope-scenarios';
import { requirementPageListSearchSchema } from '../requirement-page-list-search';
import { breakingScenarioRows, brokenMap, stakeRows } from '../requirement-page-utils';
import { buildRequirementsGraph, requirementNodeId } from '../requirements-graph-utils';
import { protectedCriteria } from '../requirements-utils';
import { BreakingScenariosSection } from './breaking-scenarios-section';
import { RequirementPartiesSection } from './requirement-parties-section';
import { RequirementStakeSection } from './requirement-stake-section';
import { RequirementTargetsSection } from './requirement-targets-section';

export type RequirementRow = NonNullable<inferRouterOutputs<TRPCRouter>['requirements']['getRequirement']>;

const Chips: FunctionComponent<{ labels: ReadonlyArray<{ key: string, label: string }> }> = ({ labels }) => (
  labels.length === 0
    ? <EmptyValue />
    : <div className="flex flex-wrap gap-2">{labels.map(({ key, label }) => <Chip key={key} label={label} />)}</div>
);

interface RequirementPageProps {
  requirement: RequirementRow,
  onEdit: () => void,
}

/** Everything about one requirement on one page: what it protects and who it is owed to, then each concern as a list or a graph. */
export const RequirementPage: FunctionComponent<RequirementPageProps> = ({ requirement, onEdit }) => {
  const { filters, setFilters } = useUrlListFilters(requirementPageListSearchSchema);
  const { id: requirementId, organizationId } = requirement;
  const chain = usePrimaryAssetChain(organizationId);
  const { data: scenarios } = useScopeScenarios(organizationId, true);
  const withChain = (title: string, section: (loaded: PrimaryAssetChain) => ReactNode): ReactNode =>
    (chain === null ? <SectionPending title={title} /> : section(chain));

  const names = new Map((chain?.assets ?? []).map((asset) => [asset.id, asset.name]));
  const nameOf = (assetId: string): string => names.get(assetId) ?? '';
  const scenarioRows = scenarios === undefined ? undefined : breakingScenarioRows(scenarios, [requirementId]);
  const scenariosGraph = chain === null || scenarioRows === undefined
    ? null
    : buildRequirementsGraph(
      [requirement],
      chain.assets.map((asset) => ({ ...asset, businessValueCategories: [...asset.businessValueCategories] })),
      brokenMap(chain.brokenBy),
      scenarioRows.map((row) => row.scenario),
    );

  return (
    <div className="flex flex-col gap-6">
      <DetailHero
        icon={<ShieldCheck size={24} aria-hidden />}
        kind={t`Requirement`}
        name={requirement.name}
        actions={<Button onClick={onEdit}><Trans>Edit</Trans></Button>}
      />

      <SectionCard title={t`Requirement details`}>
        <DescriptionField title={t`Description`} value={requirement.description} />
        <div className="grid grid-cols-3 gap-4">
          <CardField title={t`Protects`}>
            <Chips labels={protectedCriteria(requirement).map((criterion) => ({ key: criterion, label: securityCriterionLabel(criterion) }))} />
          </CardField>
          <CardField title={t`Interested parties`}>
            <Chips labels={requirement.interestedParties.map((party) => ({ key: party.id, label: party.name }))} />
          </CardField>
          <CardField title={t`Loss drivers opened when broken`}>
            <Chips labels={requirement.lossDrivers.map((driver) => ({ key: driver.id, label: driver.name }))} />
          </CardField>
        </div>
      </SectionCard>

      {withChain(t`Targets`, (loaded) => (
        <RequirementTargetsSection
          requirement={requirement}
          organizationId={organizationId}
          chain={loaded}
          view={filters.targetsView}
          onViewChange={(targetsView) => setFilters({ targetsView })}
        />
      ))}

      {withChain(t`Primary assets that put it at stake`, (loaded) => (
        <RequirementStakeSection
          requirementId={requirementId}
          organizationId={organizationId}
          chain={loaded}
          rows={stakeRows(loaded.model, loaded.links, loaded.assets.map((asset) => asset.id), [requirementId])}
          view={filters.stakeView}
          onViewChange={(stakeView) => setFilters({ stakeView })}
        />
      ))}

      <BreakingScenariosSection
        title={t`Risk scenarios that break it`}
        markedNodeId={requirementNodeId(requirement.id)}
        organizationId={organizationId}
        rows={scenarioRows}
        nameOf={nameOf}
        graphModel={scenariosGraph}
        arrowsLegend={t`The arrows follow a risk scenario from the primary asset it targets to the requirement it breaks.`}
        emptyText={t`No scenario of the risk scope breaks it.`}
        storageKey="requirement-page-scenarios"
        view={filters.scenariosView}
        onViewChange={(scenariosView) => setFilters({ scenariosView })}
      />

      {withChain(t`Interested parties`, (loaded) => (
        <RequirementPartiesSection
          requirement={requirement}
          organizationId={organizationId}
          chain={loaded}
          view={filters.partiesView}
          onViewChange={(partiesView) => setFilters({ partiesView })}
        />
      ))}
    </div>
  );
};
