import { useQuery } from '@tanstack/react-query';
import type { CoverageBucket, PostureSource, StrengthRung } from '@app/module/client';
import type { MitreTechniqueSummary } from './risk-scenario-utils';
import type { NamedRungs } from '../controls/capability/utils/named-rungs-utils';
import type { MeasuredLeverGains, TopControlToImprove, WhatIfEntry } from './scenario-control-rows-utils';
import { useTRPC } from '../../lib';
import { namedRungsOf } from '../controls/capability/utils/named-rungs-utils';
import { isControlDeployed } from './risk-scenario-utils';
import {
  bestAleReduction, groupWhatIfByControl, isControlAtMaximum, isWhatIfStale, measuredPostureSteps, measuredTopControls, selectTopControls,
} from './scenario-control-rows-utils';

export type { WhatIfEntry } from './scenario-control-rows-utils';

export interface ControlRow {
  id: string,
  name: string,
  externalId: string,
  ttps: Array<MitreTechniqueSummary>,
  /** The posture of the scenario's own scope, the one its run is priced on. */
  strengthRung: StrengthRung,
  coverageBucket: CoverageBucket,
  strengthSource: PostureSource,
  coverageSource: PostureSource,
  /** Deployed = above the L0/L0 baseline. */
  isDeployed: boolean,
  isAssessed: boolean,
  /** A layer's own level names, which name its strength rungs. */
  named: NamedRungs | null,
  /** Counted on the assets carrying the scenario's data rather than on the scope's estate. */
  isMeasured: boolean,
}

const TOP_CONTROLS_LIMIT = 3;

/** Whether the rows and their moves are read yet, or never will be: a source they read failed. */
export type ControlRowsStatus = 'pending' | 'error' | 'success';

interface UseScenarioControlRowsParams {
  riskScenarioId: string,
  organizationId: string,
  attackOutcomeId: string,
}

export const useScenarioControlRows = ({ riskScenarioId, organizationId, attackOutcomeId }: UseScenarioControlRowsParams) => {
  const trpc = useTRPC();
  const capabilitiesQuery = useQuery(trpc.riskScenarios.getControlCapabilitiesForRiskScenario.queryOptions({ riskScenarioId }));
  const techniquesQuery = useQuery(trpc.attackOutcomes.getMitreTechniquesForOutcome.queryOptions({ attackOutcomeId, organizationId }));
  const { data: latestRun } = useQuery(trpc.crqIndicators.getLatestRun.queryOptions({ riskScenarioId }));
  const whatIfQuery = useQuery(trpc.crqIndicators.getWhatIfResults.queryOptions({ riskScenarioId }));
  const measuredLeversQuery = useQuery(trpc.crqIndicators.getScenarioMeasuredLevers.queryOptions({ riskScenarioId }));
  const measuredControlsQuery = useQuery(trpc.crqIndicators.getScenarioMeasuredControls.queryOptions({ riskScenarioId }));
  const { data: capabilities, isLoading: isLoadingCapabilities } = capabilitiesQuery;
  const { data: outcomeTechniquesData, isLoading: isLoadingTechniques } = techniquesQuery;
  const { data: whatIfResults } = whatIfQuery;
  const { data: measuredLevers } = measuredLeversQuery;
  const { data: measuredControls } = measuredControlsQuery;
  const sources = [capabilitiesQuery, techniquesQuery, whatIfQuery, measuredLeversQuery, measuredControlsQuery];
  const status: ControlRowsStatus = sources.some((query) => query.isError)
    ? 'error'
    : sources.some((query) => query.isPending) ? 'pending' : 'success';

  if (!capabilities || !outcomeTechniquesData) {
    return {
      tableData: [] as Array<ControlRow>,
      measuredRows: [] as Array<ControlRow>,
      whatIfByControl: new Map<string, Array<WhatIfEntry>>(),
      hasWhatIfData: false,
      hasTopControls: false,
      isWhatIfStale: false,
      maxedControlIds: new Set<string>(),
      scenarioTtpIds: [] as Array<string>,
      topControlsToImprove: [] as Array<TopControlToImprove>,
      status,
      latestRun: undefined,
      isMixturePending: false,
      isLoading: isLoadingCapabilities || isLoadingTechniques,
    };
  }

  const scenarioMitreTechniques: Array<MitreTechniqueSummary> = outcomeTechniquesData.techniques
    .filter((tech) => tech.weight > 0)
    .map((tech) => ({ id: tech.mitreTechniqueId, externalId: tech.externalId, name: tech.name }));
  const scenarioTtpIds = scenarioMitreTechniques.map((tech) => tech.id);
  const scenarioTtpSet = new Set(scenarioTtpIds);
  const ttpMap = new Map(scenarioMitreTechniques.map((tech) => [tech.id, tech]));

  const { whatIfByControl, hasWhatIfData } = groupWhatIfByControl(
    whatIfResults ?? [],
    new Set(capabilities.map((c) => c.id)),
  );

  const measuredOf = new Map((measuredControls ?? []).map((control) => [control.capabilityId, control]));
  const namedOf = (control: { parentId: string | null, rungLabels: Array<{ rung: string, label: string }> }) =>
    namedRungsOf({ parentId: control.parentId, rungs: control.rungLabels });

  // The engine prices a control on the actors' whole repertoires, which is wider than the outcome's
  // curated techniques, so a control the run priced is listed even when it covers none of them.
  const rows: Array<ControlRow> = capabilities
    .filter((c) => whatIfByControl.has(c.id) || c.mitreTechniqueIds.some((id) => scenarioTtpSet.has(id)))
    .map((c) => {
      const measured = measuredOf.get(c.id);
      return {
        id: c.id,
        name: c.name,
        externalId: c.externalId,
        ttps: c.mitreTechniqueIds
          .filter((id) => scenarioTtpSet.has(id))
          .map((id) => ttpMap.get(id))
          .filter((tech): tech is MitreTechniqueSummary => tech !== undefined),
        strengthRung: c.strengthRung,
        coverageBucket: c.coverageBucket,
        strengthSource: c.strengthSource,
        coverageSource: c.coverageSource,
        isDeployed: isControlDeployed(c.strengthRung, c.coverageBucket),
        isAssessed: c.isAssessed,
        named: measured === undefined ? null : namedOf(measured),
        isMeasured: measured !== undefined,
      };
    });

  const maxedControlIds = new Set(capabilities.filter(isControlAtMaximum).map((c) => c.id));

  const tableData: Array<ControlRow> = hasWhatIfData
    ? [...rows].sort((a, b) => bestAleReduction(whatIfByControl.get(b.id)) - bestAleReduction(whatIfByControl.get(a.id)))
    : rows;

  const controlById = new Map(rows.map((row) => [row.id, { externalId: row.externalId, name: row.name }]));
  const measuredGains = (measuredLevers ?? []).map((entry): MeasuredLeverGains => ({
    controlId: entry.controlId,
    externalId: entry.capabilityExternalId,
    name: entry.controlName,
    named: namedRungsOf({ parentId: entry.parentId, rungs: entry.rungLabels }),
    strengthRung: entry.strengthRung,
    coverageBucket: entry.coverageBucket,
    fixFailing: entry.lever.state === 'amount' ? { failingAssets: entry.lever.failingAssets, mean: entry.lever.mean } : null,
    topRung: entry.topRung.state === 'amount'
      ? { currentStrength: entry.topRung.currentStrength, upgradedStrength: entry.topRung.upgradedStrength, mean: entry.topRung.mean }
      : null,
  }));
  // A measured control may act on no technique of the scenario's list, so its own levers and the
  // ones every control gets are read off the measured levers rather than off that list.
  const { whatIfByControl: measuredWhatIf } = groupWhatIfByControl(whatIfResults ?? [], new Set(measuredGains.map((entry) => entry.controlId)));
  const topControlsToImprove = selectTopControls(
    new Map([...measuredWhatIf, ...whatIfByControl]),
    new Map([...measuredGains.map((entry) => [entry.controlId, entry] as const), ...controlById]),
    TOP_CONTROLS_LIMIT,
    measuredTopControls(measuredGains),
  );
  const hasTopControls = hasWhatIfData || topControlsToImprove.length > 0;

  // A measured layer usually acts on no technique the scenario's control list reads, so its row and
  // its posture moves come from its measure and its levers.
  const { whatIfByControl: measuredSteps } = groupWhatIfByControl(whatIfResults ?? [], new Set(measuredOf.keys()));
  const measuredRows = (measuredControls ?? [])
    .filter((control) => !rows.some((row) => row.id === control.capabilityId))
    .map((control): ControlRow => ({
      id: control.capabilityId,
      name: control.name,
      externalId: control.capabilityExternalId,
      ttps: control.mitreTechniqueIds
        .map((id) => ttpMap.get(id))
        .filter((tech): tech is MitreTechniqueSummary => tech !== undefined),
      strengthRung: control.strengthRung,
      coverageBucket: control.declaredCoverageBucket,
      strengthSource: 'tenant',
      coverageSource: 'tenant',
      isDeployed: isControlDeployed(control.strengthRung, control.declaredCoverageBucket),
      isAssessed: true,
      named: namedOf(control),
      isMeasured: true,
    }));
  for (const row of [...rows, ...measuredRows].filter((candidate) => candidate.isMeasured)) {
    const levers = measuredLevers?.find((entry) => entry.controlId === row.id);
    whatIfByControl.set(row.id, measuredPostureSteps(measuredSteps.get(row.id) ?? [], levers?.topRung, row.coverageBucket));
  }

  return {
    tableData,
    measuredRows,
    whatIfByControl,
    hasWhatIfData,
    isWhatIfStale: hasWhatIfData && isWhatIfStale(capabilities, whatIfByControl),
    maxedControlIds,
    scenarioTtpIds,
    hasTopControls,
    topControlsToImprove,
    status,
    latestRun,
    isMixturePending: outcomeTechniquesData.evidenceMode === 'mixture-pending',
    isLoading: isLoadingCapabilities,
  };
};
