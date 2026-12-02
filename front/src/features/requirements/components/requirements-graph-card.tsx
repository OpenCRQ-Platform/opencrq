import { Paper, Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { ColumnGraphLegendContent } from '../../../components/shared/column-graph-legend';
import type { GraphRequirement, RequirementsGraphNode, RequirementsLinkKind } from '../requirements-graph-utils';
import type { RequirementCriterion } from '../requirements-utils';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import { useTRPC } from '../../../lib';
import { useGraphView } from '../../asset-dependencies/use-graph-view';
import { GraphHistoryContext } from '../../../components/shared/graph-history';
import { assetNodeId, brokenFadedIds, brokenRequirementsById, buildRequirementsGraph, criterionCounts, filterByCriteria, isBroken, requirementsLinkKindFadedIds } from '../requirements-graph-utils';
import { REQUIREMENT_CRITERIA } from '../requirements-utils';
import { criteriaFilter } from '../../asset-dependencies/components/graph-filter-sections';
import { useGraphArrangement } from '../../asset-dependencies/use-graph-arrangement';
import { scenariosLayerFilter } from '../../risk-scenarios/graph/scenario-layer-filter';
import { SCENARIO_GLYPH, SCENARIO_INK_PROPERTY } from '../../risk-scenarios/graph/scenario-graph-paint';
import { ScenarioPanel } from '../../risk-scenarios/graph/scenario-panel';
import { useScopeScenarios } from '../../risk-scenarios/graph/use-scope-scenarios';
import { measureFitHeight } from '../../../components/shared/graph-fit-height';
import { previewedNodeId } from '../../../components/shared/column-graph-selection-utils';
import { useOpenAssetActions, useOpenRequirementActions, useOpenScenarioActions } from '../../asset-dependencies/components/graph-open-actions';
import { PrimaryAssetPanel } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { RequirementPanel } from './requirement-panel';
import { requirementsGraphImageCaption } from './requirements-graph-image-caption';
import { requirementsLinkRows } from './requirements-link-legend';
import { BROKEN_INK_PROPERTY, nodeName, REQUIREMENT_INK_PROPERTY, RequirementsGraph } from './requirements-graph';

/** The least the graph is given: the card grows to end with the first screen. */
const GRAPH_HEIGHT = 460;
const PAGE_BOTTOM_GAP = 24;

interface RequirementsGraphCardProps {
  organizationId: string,
  /** The requirements the list's search keeps, `undefined` while they load. */
  requirements: ReadonlyArray<GraphRequirement> | undefined,
  hiddenCriteria: ReadonlyArray<RequirementCriterion>,
  onHiddenCriteriaChange: (hiddenCriteria: Array<RequirementCriterion>) => void,
  /** The links from the centre of a focus the graph draws. */
  hops: FocusHops,
  onHopsChange: (hops: FocusHops) => void,
  /** The search that kept `requirements`, said again on the image the graph exports. */
  search: string,
}

export const RequirementsGraphCard: FunctionComponent<RequirementsGraphCardProps> = ({
  organizationId,
  requirements,
  hiddenCriteria,
  onHiddenCriteriaChange,
  hops,
  onHopsChange,
  search,
}) => {
  const trpc = useTRPC();
  const arrangement = useGraphArrangement('requirements', organizationId);
  const graphView = useGraphView({ layouts: ['columns'] });
  const ownSelectedId = graphView.selection?.kind === 'node' ? graphView.selection.id : null;
  const setSelectedId = (id: string | null): void => graphView.setSelection(id === null ? null : { kind: 'node', id });
  const [pickedIds, setPickedIds] = useState<ReadonlyArray<string>>([]);
  const [dismissedPick, setDismissedPick] = useState('');
  const pickKey = pickedIds.join('\n');
  const selectedId = pickedIds.length > 1 && dismissedPick === pickKey ? null : previewedNodeId(pickedIds, ownSelectedId);
  const [brokenFaded, setBrokenFaded] = useState(false);
  const [fadedLinkKinds, setFadedLinkKinds] = useState<ReadonlySet<RequirementsLinkKind>>(new Set());
  const [scenariosLayer, setScenariosLayer] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const openAssetActions = useOpenAssetActions();
  const openRequirementActions = useOpenRequirementActions();
  const openScenarioActions = useOpenScenarioActions();

  const nodeActions = (node: RequirementsGraphNode): Array<ColumnGraphNodeAction> => {
    if (node.kind === 'requirement') {
      return openRequirementActions(organizationId, node.requirement.id);
    }
    if (node.kind === 'scenario') {
      return openScenarioActions(organizationId, node.scenario.id);
    }
    if (node.kind === 'asset') {
      return openAssetActions('primary', node.asset.id);
    }
    return [];
  };

  const { data: assets, isError: isAssetsError, refetch: refetchAssets } = useQuery(trpc.primaryAssets.getPrimaryAssets.queryOptions({ organizationId }));
  const { data: broken, isError: isBrokenError, refetch: refetchBroken } = useQuery(trpc.requirements.getBrokenRequirementsInScope.queryOptions({ organizationId }));
  const { data: scopeScenarios, isError: isScenariosError, refetch: refetchScenarios } = useScopeScenarios(organizationId, scenariosLayer);

  // The overlay covers the page, so the key that leaves every other overlay has to leave this one.
  useEffect(() => {
    if (!isFullScreen) {
      return;
    }
    const leave = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setIsFullScreen(false);
      }
    };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [isFullScreen]);

  const isLoaded = requirements !== undefined && assets !== undefined && broken !== undefined && (!scenariosLayer || scopeScenarios !== undefined);
  const hasFailed = !isLoaded && (isAssetsError || isBrokenError || (scenariosLayer && isScenariosError));
  const isFramed = isLoaded || hasFailed;
  const graphAreaRef = useRef<HTMLDivElement>(null);
  const [graphHeight, setGraphHeight] = useState(GRAPH_HEIGHT);
  // Measured rather than summed. The resize this causes measures again,
  // to the same value, so it settles.
  useEffect(() => {
    const area = graphAreaRef.current;
    const card = area?.parentElement;
    if (!isFramed || isFullScreen || area === null || card === null || card === undefined) {
      return;
    }
    const fit = (): void => {
      const below = card.getBoundingClientRect().bottom - area.getBoundingClientRect().bottom;
      setGraphHeight(measureFitHeight(area, below, PAGE_BOTTOM_GAP, GRAPH_HEIGHT));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(card);
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [isFramed, isFullScreen]);

  const searched = requirements ?? [];
  const counts = criterionCounts(searched);
  const hidden = new Set(hiddenCriteria);
  const model = buildRequirementsGraph(filterByCriteria(searched, hidden), assets ?? [], brokenRequirementsById(broken ?? []), scenariosLayer ? scopeScenarios : undefined);
  const selected = model.nodes.find((node) => node.id === selectedId);
  const nameOfPicked = (id: string): string => {
    const node = model.nodes.find((candidate) => candidate.id === id);
    return node === undefined ? '' : nodeName(node);
  };
  const preview: SelectionPreviewProps | undefined = pickedIds.length > 1 && selected !== undefined
    ? { options: pickedIds.map((id) => ({ id, label: nameOfPicked(id) })), value: selected.id, onChange: setSelectedId }
    : undefined;
  const brokenCount = model.nodes.filter(isBroken).length;
  const scenarioCount = model.nodes.filter((node) => node.kind === 'scenario').length;
  const scenarioInk = `var(${SCENARIO_INK_PROPERTY})`;
  const linkFadedIds = requirementsLinkKindFadedIds(model, fadedLinkKinds);
  const fadedIds = !brokenFaded && linkFadedIds.size === 0 ? undefined : new Set([...(brokenFaded ? brokenFadedIds(model) : []), ...linkFadedIds]);
  const toggleLinkKind = (kind: RequirementsLinkKind): void => {
    const next = new Set(fadedLinkKinds);
    if (!next.delete(kind)) {
      next.add(kind);
    }
    setFadedLinkKinds(next);
  };

  const toggleCriterion = (criterion: RequirementCriterion): void => onHiddenCriteriaChange(hidden.has(criterion)
    ? hiddenCriteria.filter((candidate) => candidate !== criterion)
    : REQUIREMENT_CRITERIA.filter((candidate) => candidate === criterion || hidden.has(candidate)));

  const filters = {
    sections: [
      criteriaFilter({ counts, hidden: hiddenCriteria, onToggle: toggleCriterion, tintProperty: REQUIREMENT_INK_PROPERTY }),
      scenariosLayerFilter(scopeScenarios?.length ?? 0, scenariosLayer, scenarioInk, () => setScenariosLayer(!scenariosLayer)),
    ],
    onClear: () => {
      setScenariosLayer(false);
      onHiddenCriteriaChange([]);
    },
  };

  const legend: ColumnGraphLegendContent = {
    sections: [
      {
        id: 'nodes',
        title: t`Nodes`,
        rows: [
          {
            id: 'broken',
            label: t`Broken by at least one scenario of the risk scope`,
            swatch: <span aria-hidden className="size-2.5 rounded-[3px]" style={{ border: `2px solid var(${BROKEN_INK_PROPERTY})` }} />,
            count: brokenCount,
            faded: brokenFaded,
            onToggleFaded: () => setBrokenFaded(!brokenFaded),
          },
          { id: 'untargeted', label: t`Primary assets targeted by no requirement are not drawn.` },
          ...(scenarioCount === 0
            ? []
            : [{
              id: 'scenario',
              label: t`Risk scenario`,
              count: scenarioCount,
              swatch: (
                <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: scenarioInk }}>
                  {SCENARIO_GLYPH.map((primitive) => (primitive.shape === 'path' ? <path key={primitive.d} d={primitive.d} /> : null))}
                </svg>
              ),
            }]),
        ],
      },
      {
        id: 'links',
        title: t`Links`,
        rows: [
          ...requirementsLinkRows(model, fadedLinkKinds, toggleLinkKind),
          { id: 'arrow', label: t`The arrow points at the requirement, the way an outage travels.` },
          ...(scenarioCount === 0 ? [] : [{ id: 'scenario-links', label: t`A red line joins a risk scenario to what it targets and to the requirements it breaks.` }]),
        ],
      },
    ],
  };

  const body = (() => {
    if (!isFramed) {
      return (
        <div className="flex items-center justify-center" style={{ minHeight: GRAPH_HEIGHT }}>
          <Spinner />
        </div>
      );
    }
    return (
      <div ref={graphAreaRef} className="@container relative flex min-h-0 flex-1 flex-col">
        <RequirementsGraph
          model={model}
          selectedId={selected === undefined ? null : selected.id}
          onSelect={setSelectedId}
          onPick={setPickedIds}
          fitSignal={fitSignal}
          arrangement={arrangement}
          isFullScreen={isFullScreen}
          onToggleFullScreen={() => {
            setIsFullScreen((current) => !current);
            setFitSignal((signal) => signal + 1);
          }}
          height={isFullScreen ? undefined : graphHeight}
          nodeActions={nodeActions}
          fadedIds={fadedIds}
          hops={hops}
          onHopsChange={onHopsChange}
          addressedFocus={{ centres: graphView.centres, onFocusChange: graphView.onFocusChange }}
          toolbar={{ legend, filters }}
          status={{
            emptyState: (
              <p className="text-default-secondary">
                {searched.length === 0
                  ? <Trans>No requirement matches the search.</Trans>
                  : <Trans>No requirement protects the criteria shown.</Trans>}
              </p>
            ),
            failure: hasFailed
              ? {
                title: t`Failed to load the requirements graph`,
                description: t`An error occurred while reading the primary assets and the broken requirements. Please try again.`,
                onRetry: () => {
                  void refetchAssets();
                  void refetchBroken();
                  if (scenariosLayer) {
                    void refetchScenarios();
                  }
                },
              }
              : undefined,
          }}
          imageCaption={() => requirementsGraphImageCaption(model, { hiddenCriteria, search })}
        />
        {selected?.kind === 'scenario' && (
          <ScenarioPanel
            key={selected.id}
            scenario={selected.scenario}
            linked={{
              assets: model.edges.filter((edge) => edge.target === selected.id && edge.scenarioKind === 'hits')
                .map((edge) => ({ id: edge.source, name: nameOfPicked(edge.source) })),
              requirements: model.edges.filter((edge) => edge.target === selected.id && edge.scenarioKind === 'breaks')
                .map((edge) => ({ id: edge.source, name: nameOfPicked(edge.source) })),
            }}
            organizationId={organizationId}
            onSelectNode={setSelectedId}
            preview={preview}
            onClose={() => {
              setSelectedId(null);
              setDismissedPick(pickKey);
            }}
          />
        )}
        {selected?.kind === 'asset' && (
          <PrimaryAssetPanel
            key={selected.asset.id}
            assetId={selected.asset.id}
            organizationId={organizationId}
            preview={preview}
            onSelectNode={(primaryAssetId) => setSelectedId(assetNodeId(primaryAssetId))}
            onClose={() => {
              setSelectedId(null);
              setDismissedPick(pickKey);
            }}
          />
        )}
        {selected?.kind === 'requirement' && (
          <RequirementPanel
            key={selected.id}
            requirement={selected.requirement}
            breakingScenarios={selected.breakingScenarios}
            primaryAssets={assets ?? []}
            organizationId={organizationId}
            onSelectPrimaryAsset={(primaryAssetId) => setSelectedId(assetNodeId(primaryAssetId))}
            preview={preview}
            onClose={() => {
              setSelectedId(null);
              setDismissedPick(pickKey);
            }}
          />
        )}
      </div>
    );
  })();

  return (
    <GraphHistoryContext value={graphView.history}>
      <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
        {body}
      </Paper>
    </GraphHistoryContext>
  );
};
