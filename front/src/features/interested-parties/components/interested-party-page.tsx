import { Button } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Users } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import type { PrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import type { StakeRow } from '../../requirements/requirement-page-utils';
import { DescriptionField, InfoField, SectionCard } from '../../../components/shared';
import { DetailHero } from '../../../components/shared/detail-hero';
import { SectionPending } from '../../../components/shared/section-pending';
import { useUrlListFilters } from '../../../hooks';
import { formatList } from '../../../utils/format-list';
import { formatNumber } from '../../../utils/format-number';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { ChainGraphCard } from '../../primary-assets/components/chain-graph-card';
import { PrimaryAssetSection } from '../../primary-assets/components/primary-asset-section';
import { BreakingScenariosSection } from '../../requirements/components/breaking-scenarios-section';
import { StakeTable } from '../../requirements/components/requirement-stake-section';
import { breakingScenarioRows, brokenMap, buildStakeGraph, stakeRows, withParties } from '../../requirements/requirement-page-utils';
import { buildRequirementsGraph, partyNodeId } from '../../requirements/requirements-graph-utils';
import { useScopeScenarios } from '../../risk-scenarios/graph/use-scope-scenarios';
import { interestedPartyPageListSearchSchema } from '../interested-party-page-list-search';
import { PartyRequirementsSection } from './party-requirements-section';

interface InterestedPartyPageProps {
  party: { id: string, name: string, description: string | null, organizationId: string },
  onEdit: () => void,
}

/** Everything about one interested party on one page: what is owed to it, what that rests on and what breaks it. */
export const InterestedPartyPage: FunctionComponent<InterestedPartyPageProps> = ({ party, onEdit }) => {
  const { filters, setFilters } = useUrlListFilters(interestedPartyPageListSearchSchema);
  const { organizationId } = party;
  const chain = usePrimaryAssetChain(organizationId);
  const { data: scenarios } = useScopeScenarios(organizationId, true);
  const withChain = (title: string, section: (loaded: PrimaryAssetChain) => ReactNode): ReactNode =>
    (chain === null ? <SectionPending title={title} /> : section(chain));

  const owed = (chain?.requirements ?? []).filter((requirement) => requirement.interestedParties.some((owner) => owner.id === party.id));
  const owedIds = owed.map((requirement) => requirement.id);
  const requirementNames = new Map(owed.map((requirement) => [requirement.id, requirement.name]));
  const namesOf = (ids: ReadonlyArray<string>): string => formatList(ids.map((id) => requirementNames.get(id) ?? ''));
  const assetNames = new Map((chain?.assets ?? []).map((asset) => [asset.id, asset.name]));
  const nameOf = (assetId: string): string => assetNames.get(assetId) ?? '';
  const graphAssets = (chain?.assets ?? []).map((asset) => ({ ...asset, businessValueCategories: [...asset.businessValueCategories] }));
  const broken = brokenMap(chain?.brokenBy ?? new Map());

  const scenarioRows = scenarios === undefined || chain === null ? undefined : breakingScenarioRows(scenarios, owedIds);
  const brokenOwed = owed.filter((requirement) => (broken.get(requirement.id)?.length ?? 0) > 0);
  const scenariosGraph = scenarioRows === undefined
    ? null
    : withParties(buildRequirementsGraph(brokenOwed, graphAssets, broken, scenarioRows.map((row) => row.scenario)), [party], brokenOwed.map((requirement) => requirement.id));

  const stakeSection = (loaded: PrimaryAssetChain): ReactNode => {
    const rows = stakeRows(loaded.model, loaded.links, loaded.assets.map((asset) => asset.id), owedIds);
    const emptyText = t`No primary asset puts a requirement owed to this interested party at stake.`;
    return (
      <PrimaryAssetSection title={t`Primary assets at stake`} view={filters.stakeView} onViewChange={(stakeView) => setFilters({ stakeView })}>
        {filters.stakeView === 'list' && (
          <StakeTable
            rows={rows}
            organizationId={organizationId}
            nameOf={nameOf}
            requirementsOf={(row: StakeRow) => namesOf(row.requirementIds)}
            storageKey="interested-party-page-stake"
            emptyText={emptyText}
          />
        )}
        {filters.stakeView === 'graph' && (
          <ChainGraphCard
            instanceKey="interested-party-page:stake"
            markedNodeId={partyNodeId(party.id)}
            organizationId={organizationId}
            model={withParties(buildStakeGraph(owed, rows, loaded.model, loaded.links, graphAssets, broken), [party], owedIds)}
            arrowsLegend={t`The arrows follow an outage from a primary asset, through the assets depending on it, to the requirements owed to this interested party.`}
            emptyState={<p className="text-default-secondary">{emptyText}</p>}
          />
        )}
      </PrimaryAssetSection>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <DetailHero
        icon={<Users size={24} aria-hidden />}
        kind={t`Interested party`}
        name={party.name}
        actions={<Button onClick={onEdit}><Trans>Edit</Trans></Button>}
      />

      <SectionCard title={t`Interested party details`}>
        <DescriptionField title={t`Description`} value={party.description} />
        <InfoField title={t`Requirements owed`} value={chain === null ? undefined : formatNumber(owed.length)} />
      </SectionCard>

      {withChain(t`Requirements owed to it`, (loaded) => (
        <PartyRequirementsSection
          party={party}
          organizationId={organizationId}
          chain={loaded}
          owed={owed}
          view={filters.requirementsView}
          onViewChange={(requirementsView) => setFilters({ requirementsView })}
        />
      ))}

      {withChain(t`Primary assets at stake`, stakeSection)}

      <BreakingScenariosSection
        title={t`Risk scenarios that break those requirements`}
        markedNodeId={partyNodeId(party.id)}
        organizationId={organizationId}
        rows={scenarioRows}
        brokenText={(row) => namesOf(row.brokenIds)}
        nameOf={nameOf}
        graphModel={scenariosGraph}
        arrowsLegend={t`The arrows follow a risk scenario from the primary asset it targets to the requirement it breaks and the interested party it is owed to.`}
        emptyText={t`No scenario of the risk scope breaks a requirement owed to this interested party.`}
        storageKey="interested-party-page-scenarios"
        view={filters.scenariosView}
        onViewChange={(scenariosView) => setFilters({ scenariosView })}
      />
    </div>
  );
};
