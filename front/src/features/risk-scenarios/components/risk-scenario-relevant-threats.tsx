import type { HarvestAdmissionReason, ThreatEntityType, ThreatSourceKind } from '@app/module/client';
import { HARVEST_LABEL, resolveSeverityBand } from '@app/module/client';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Icon, Text } from '@filigran/design-system';
import { SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { ScoreGaugeMark, severityBandLabel } from '../../finding-score';
import { useTRPC } from '../../../lib';
import { localTableStateCollection } from '../../../stores';
import {
  ActivityGradeBadge,
  composeThreatScore,
  DimensionTags,
  HiddenThreatsAlert,
  observedAtSortValue,
  RelevanceBand,
  RelevanceProofPanel,
  ResourceLevelValue,
  threatScoreSortKey,
  ThreatTypeBadge,
} from '../../threats';
import { useCounterparts, XtmRowMarks } from '../../xtm/xtm-counterparts';
import { GapIcon } from '../../../components/ui/gap-icon';
import { sourceKindLabel } from '../../threats/components/threat-list-utils';
import { WeighingRuleSentence } from './weighing-rule-sentence';
import { resolveRelevantThreatsEmptyState } from './risk-scenario-relevant-threats-utils';

interface RiskScenarioRelevantThreatsProps {
  riskScenarioId: string,
  riskScenarioName: string,
}

export const RELEVANT_THREATS_TABLE_ID = 'riskScenarioRelevantThreatsV2';

// The table shipped under this id before the V2 rewrite changed its column set; cleared once so an
// orphaned entry doesn't linger in every reader's `localStorage` forever.
const PREVIOUS_RELEVANT_THREATS_TABLE_ID = 'riskScenarioRelevantThreats';

export interface RelevantThreatRow {
  id: string,
  stixId: string,
  name: string,
  entityType: ThreatEntityType,
  activityScore: number | null,
  activityWeight: number,
  lastObservedAt: Date | string | null,
  combinedRelevance: number,
  resourceLevel: string | null,
  countries: Array<string>,
  sectors: Array<string>,
  matchedCountries: Array<string>,
  matchedSector: string | null,
  kind: ThreatSourceKind,
  harvestAdmission: HarvestAdmissionReason | null,
}

const harvestAdmissionLabel = (reason: HarvestAdmissionReason): string => {
  switch (reason) {
    case 'judgment': return t({ message: 'Judgment', context: 'why an actor counts toward harvest now, decrypt later' });
    case 'label': return t({ message: 'Analyst label', context: 'why an actor counts toward harvest now, decrypt later' });
    case 'rule': return t({ message: 'Rule', context: 'why an actor counts toward harvest now, decrypt later' });
    case 'counter': return t({ message: 'Outcome counter', context: 'why an actor counts toward harvest now, decrypt later' });
  }
};

const EmptyStatePanel: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <div className="flex flex-col items-center gap-4 py-12">
    <GapIcon name="shield-alert" size={24} className="text-default-secondary" />
    {children}
  </div>
);

export const RiskScenarioRelevantThreats: FunctionComponent<RiskScenarioRelevantThreatsProps> = ({ riskScenarioId, riskScenarioName }) => {
  const trpc = useTRPC();
  const [selectedRow, setSelectedRow] = useState<RelevantThreatRow | null>(null);
  useEffect(() => {
    if (localTableStateCollection.has(PREVIOUS_RELEVANT_THREATS_TABLE_ID)) {
      localTableStateCollection.delete([PREVIOUS_RELEVANT_THREATS_TABLE_ID]);
    }
  }, []);
  // Radix restores focus to the node that was focused when the drawer opened; a background refetch
  // remounts that row and focus falls to `<body>`. The shipped `DataTable` row carries no tab stop,
  // so this container is the only stable node to hand focus back to.
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const { data: relevant, isLoading: isLoadingRelevant } = useQuery(trpc.threats.getRelevantForScenario.queryOptions(
    { scenarioId: riskScenarioId },
  ));
  const { data: hasAnyAnalyses, isLoading: isLoadingAnalyses } = useQuery(trpc.threats.hasAny.queryOptions());
  const isLoading = isLoadingRelevant || isLoadingAnalyses;

  const items = relevant?.items ?? [];
  // The same threats in OpenCTI and OpenAEV, by STIX id: one batched lookup, nothing while not connected.
  const counterparts = useCounterparts('THREAT', items.map((item) => item.stixId));
  const emptyState = isLoading ? null : resolveRelevantThreatsEmptyState({
    itemCount: items.length,
    hasAnyAnalyses: hasAnyAnalyses ?? false,
  });

  if (emptyState !== null) {
    return (
      <SectionCard title={t`Relevant Threats`}>
        <HiddenThreatsAlert />
        <EmptyStatePanel>
          <div className="text-center">
            <Text as="p" variant="title-sm" className="font-medium">
              {emptyState === 'no-analyses'
                ? <Trans>No threats imported yet</Trans>
                : <Trans>No relevant threats found</Trans>}
            </Text>
            <Text variant="content-compact" className="text-default-secondary">
              {emptyState === 'no-analyses'
                ? <Trans>Upload a STIX bundle to start analyzing threats.</Trans>
                : <WeighingRuleSentence />}
            </Text>
          </div>
          <Link
            from="/$tenantId/{-$organizationId}"
            to="threat-center"
            className="text-filigran-brand-primary hover:underline"
          >
            <Text as="span" variant="content-compact" className="inline-flex items-center gap-1.5">
              <Icon name="upload" size={16} />
              <Trans>Upload a bundle</Trans>
            </Text>
          </Link>
        </EmptyStatePanel>
      </SectionCard>
    );
  }

  const isHarvest = items.some((item) => item.harvestAdmission !== null);
  const columns: Array<ColumnDefWithOptionsHeader<RelevantThreatRow, unknown>> = [
    {
      id: 'name',
      accessorKey: 'name',
      header: t`Name`,
      size: 180,
      cell: ({ row }): ReactElement => (
        <span className="inline-flex items-center gap-2">
          <Text as="span" variant="content-base-medium" className="text-default-primary">{row.original.name}</Text>
          <XtmRowMarks counterparts={counterparts.filter((c) => c.key === row.original.stixId.toLowerCase())} />
        </span>
      ),
    },
    {
      id: 'score',
      accessorFn: (row: RelevantThreatRow): number => threatScoreSortKey(row.combinedRelevance, row.activityWeight),
      header: t`Score`,
      size: 90,
      cell: ({ row }): ReactElement => {
        const score = composeThreatScore(row.original.combinedRelevance, row.original.activityWeight);
        const band = resolveSeverityBand(score);
        const bandWord = severityBandLabel(band);
        return (
          <span className="flex h-full items-center gap-2">
            <span className="sr-only">{t`Opens the evidence behind this threat's score`}</span>
            <ScoreGaugeMark score={score} band={band} label={t`Threat score: ${score} out of 100, ${bandWord} band`} />
          </span>
        );
      },
    },
    {
      id: 'entityType',
      accessorKey: 'entityType',
      header: t`Type`,
      size: 140,
      cell: ({ row }): ReactElement => <ThreatTypeBadge entityType={row.original.entityType} />,
    },
    ...(isHarvest ? [{
      id: 'harvestAdmission',
      accessorFn: (row: RelevantThreatRow): string => (row.harvestAdmission === null ? '' : harvestAdmissionLabel(row.harvestAdmission)),
      header: t`Admitted by`,
      size: 140,
      cell: ({ row }: { row: { original: RelevantThreatRow } }): ReactElement => (
        <span>{row.original.harvestAdmission === null ? null : harvestAdmissionLabel(row.original.harvestAdmission)}</span>
      ),
    }] : []),
    {
      id: 'source',
      accessorFn: (row: RelevantThreatRow): string => sourceKindLabel(row.kind),
      header: t`Source`,
      size: 130,
      cell: ({ row }): ReactElement => <span className="whitespace-nowrap">{sourceKindLabel(row.original.kind)}</span>,
    },
    {
      id: 'relevance',
      accessorFn: (row: RelevantThreatRow): number => row.combinedRelevance,
      header: t`Relevance`,
      size: 160,
      cell: ({ row }): ReactElement => <RelevanceBand relevance={row.original.combinedRelevance} />,
    },
    {
      id: 'activity',
      accessorFn: (row: RelevantThreatRow) => observedAtSortValue(row.lastObservedAt),
      sortUndefined: 'last',
      sortDescFirst: true,
      header: t`Observed activity`,
      size: 150,
      cell: ({ row }): ReactElement => (
        <ActivityGradeBadge lastObservedAt={row.original.lastObservedAt} />
      ),
    },
    {
      id: 'resourceLevel',
      header: t`Resource level`,
      size: 130,
      enableSorting: false,
      cell: ({ row }): ReactElement => <ResourceLevelValue value={row.original.resourceLevel} />,
    },
    {
      id: 'countries',
      header: t`Countries`,
      size: 220,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <DimensionTags kind="country" values={row.original.countries} matchedValues={row.original.matchedCountries} />
      ),
    },
    {
      id: 'sectors',
      header: t`Sectors`,
      size: 220,
      enableSorting: false,
      cell: ({ row }): ReactElement => (
        <DimensionTags kind="sector" values={row.original.sectors} matchedValues={row.original.matchedSector === null ? [] : [row.original.matchedSector]} />
      ),
    },
  ];

  return (
    <SectionCard title={t`Relevant Threats`}>
      <HiddenThreatsAlert />
      {isHarvest && (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>An actor counts toward encrypted data exfiltration, the outcome of harvest now, decrypt later, through the first that applies: a judgment, the analyst label {HARVEST_LABEL} (on the actor or on a campaign attributed to it), the rule (a state-sponsored actor likely to lead to Espionage that uses a bulk collection technique such as network sniffing or adversary-in-the-middle, at its Espionage probability), or the outcome counter when it gives more.</Trans>
        </Text>
      )}
      <div ref={tableContainerRef} tabIndex={-1}>
        <DataPageLayout
          data={items}
          isLoading={isLoading}
          columns={columns}
          storageKey={RELEVANT_THREATS_TABLE_ID}
          search={{ placeholder: t`Search threats...`, texts: (threat) => [threat.name] }}
          initialSorting={[{ id: 'score', desc: true }]}
          onClickRow={(row) => setSelectedRow(row.original)}
        />
      </div>
      <RelevanceProofPanel
        target={selectedRow && {
          scenarioId: riskScenarioId,
          scenarioName: riskScenarioName,
          analysisId: selectedRow.id,
          name: selectedRow.name,
          combinedRelevance: selectedRow.combinedRelevance,
          resourceLevel: selectedRow.resourceLevel,
          countries: selectedRow.countries,
          sectors: selectedRow.sectors,
          matchedCountries: selectedRow.matchedCountries,
          matchedSector: selectedRow.matchedSector,
        }}
        onClose={() => setSelectedRow(null)}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          tableContainerRef.current?.focus();
        }}
      />
    </SectionCard>
  );
};
