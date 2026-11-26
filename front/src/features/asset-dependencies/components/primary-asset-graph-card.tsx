import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SECURITY_NEED_LEVELS } from '@app/module/client';
import { Button, Paper, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, Plus, Unplug, Zap } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { RequirementCriterion } from '../../requirements/requirements-utils';
import type { DependencyGraphSelection } from '../dependency-graph-utils';
import type { ColumnGraphFocusHopsProps, ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { FocusHops, FocusScope } from '../../../components/shared/column-graph-focus-hops-utils';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import type { PrimaryGraphAsset, PrimaryGraphLink, PrimaryGraphNode, PrimaryLinkKind, PrimaryNodeCategory, RequirementGraphNode, ScenarioGraphNode } from '../primary-asset-graph-utils';
import type { FailingOption } from '../blast-scenario-utils';
import type { DependencyGraphView } from '../graph-view-options';
import type { ColumnGraphFilterSection } from '../../../components/shared/column-graph-filters-utils';
import type { ColumnGraphLegendContent, ColumnGraphLegendRow } from '../../../components/shared/column-graph-legend';
import type { ColumnGraphToolbarSlots, ColumnGraphViews, ToolbarAction } from '../../../components/shared/column-graph-toolbar';
import { previewedNodeId } from '../../../components/shared/column-graph-selection-utils';
import { DEPENDENCY_GRAPH_VIEWS, dependencyGraphViews } from '../graph-view-options';
import { useGraphView } from '../use-graph-view';
import { GraphHistoryContext } from '../../../components/shared/graph-history';
import { usePersistedView } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { useTheme } from '../../../providers/theme-provider';
import { cn, resolveOptionFilter } from '../../../utils';
import { overallSecurityNeed } from '../../primary-assets/primary-asset-fields-utils';
import { RequirementPanel } from '../../requirements/components/requirement-panel';
import { scenariosLayerFilter } from '../../risk-scenarios/graph/scenario-layer-filter';
import { SCENARIO_GLYPH, SCENARIO_INK_PROPERTY, SCENARIO_LINK_WIDTH } from '../../risk-scenarios/graph/scenario-graph-paint';
import { LINK_COLOR_PROPERTY } from '../../../components/shared/column-graph-paint';
import { ScenarioPanel } from '../../risk-scenarios/graph/scenario-panel';
import { useScopeScenarios } from '../../risk-scenarios/graph/use-scope-scenarios';
import { REQUIREMENT_CRITERIA } from '../../requirements/requirements-utils';
import { getLinkStrengthLabel, thresholdLabel } from '../link-strength-labels';
import { buildPrimaryAssetGraph, categoryCounts, categoryFadedIds, categoryHiddenIds, criterionCounts, fadedIdsOfPrimary, levelCategory, linkKindFadedIds, linksOfKeptAssets, primaryLinkKindCounts, requirementsAtStake, strengthCounts } from '../primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE, filterLinksByResourceType, resourceTypeOptions } from '../primary-to-primary-links-utils';
import { useBlastThreshold } from '../blast-radius-threshold';
import { failSelectionBlock, fallingCounts, MAX_FAILING_ASSETS, pickedPrimaryAssets } from '../blast-radius-utils';
import { useAssetPages } from '../hooks/use-asset-pages';
import { useGraphArrangement } from '../use-graph-arrangement';
import { measureFitHeight } from '../../../components/shared/graph-fit-height';
import { useOpenAssetActions, useOpenRequirementActions, useOpenScenarioActions } from './graph-open-actions';
import { overallLevelColorProperty, overallLevelLabel, PrimaryAssetGraph, REQUIREMENT_INK_PROPERTY } from './primary-asset-graph';
import { primaryAssetGraphFilterLines, primaryAssetGraphImageCaption } from './primary-asset-graph-image-caption';
import { PrimaryAssetGraphEdgePanel, PrimaryAssetGraphNodePanel, RequirementLinkPanel } from './primary-asset-graph-panels';
import { BlastRadiusCard } from './blast-radius-card';
import { LineSample } from './dependency-graph-legend';
import { FailingAssetPicker } from './failing-asset-picker';
import { criteriaFilter, requirementsLayerFilter, resourceTypeFilter as resourceTypeSection, strengthFilter, StrengthSample, strengthTitle } from './graph-filter-sections';

/** The least the graph is given: the card grows to end with the first screen. */
const GRAPH_HEIGHT = 460;
const PAGE_BOTTOM_GAP = 24;
/** Rounded, so a resize of a few pixels does not lay the graph out again. */
const roundedAspect = (width: number, height: number): number => Math.round((width / Math.max(1, height)) * 10) / 10;
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const SUBTLE_BORDER = '1px solid var(--fds-border-elevation-subtle-soft)';

const BROKEN_INK = 'var(--fds-color-feedback-error-primary)';
const LEGEND_LEVELS: Array<SecurityNeedLevel | null> = [...[...SECURITY_NEED_LEVELS].reverse(), null];
const SIZE_SAMPLES = [8, 11, 14];

interface PrimaryAssetGraphCardProps {
  organizationId: string,
  /** Every primary asset of the risk scope, `undefined` while they load. */
  assets: ReadonlyArray<PrimaryGraphAsset> | undefined,
  keptIds: ReadonlySet<string>,
  /** Draws exactly the links it accepts, for a graph scoped to one concern of a page. */
  keepsLink?: (link: PrimaryGraphLink) => boolean,
  hiddenStrengths: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  /** Writes the strengths hidden and, with them, the threshold of the blast radius (`thresholdOfShownLinks`), in one entry of the history. */
  onHiddenStrengthsChange: (hiddenStrengths: Array<PrimaryToPrimaryLinkStrength>) => void,
  resourceType: string,
  onResourceTypeChange: (resourceType: string) => void,
  requirementsLayer: boolean,
  onRequirementsLayerChange: (requirementsLayer: boolean) => void,
  hiddenCriteria: ReadonlyArray<RequirementCriterion>,
  onHiddenCriteriaChange: (hiddenCriteria: Array<RequirementCriterion>) => void,
  /** Draws this requirement alone, its layer always on, for a page about it. */
  focusRequirementId?: string,
  /** Stands for the card's own views on a page offering views of its own, the card then drawing its columns only. */
  views?: ColumnGraphViews<DependencyGraphView>,
  /** Where a page offering views of its own shows the blast radius in its own frame; left out, an action leads to the asset's page. */
  onShowBlastRadius?: (assetIds: Array<string>, reach: FocusHops) => void,
  focusHops?: ColumnGraphFocusHopsProps,
  focusOn?: ReadonlyArray<string>,
  /** Where a page about a requirement shows what puts it at stake: asked for by a focus centred on that requirement. */
  onShowRequirementBlastRadius?: (reach: FocusHops) => void,
  /** What else narrows the graph that the card does not hold, each said in words, for the image it exports. */
  appliedFilters?: ReadonlyArray<string>,
  /** Filters of the page's own, put first in the Filters menu. */
  extraFilters?: ReadonlyArray<ColumnGraphFilterSection>,
  /** Puts back every filter of the card and of `extraFilters`, in one write to the address. */
  onClearFilters: () => void,
  /** `false` for a card sharing its page with others: its view, focus and selection stay in the card, and the address is left alone. */
  keepsViewInAddress?: boolean,
  /** Pixels added to the height the graph fits the screen with, for a card the reader dragged taller. */
  extraHeight?: number,
  /**
   * Names this card among the others of its page, so that its display choices, its view and its
   * hidden nodes are its own: required where the page holds several graphs.
   */
  instanceKey?: string,
}

export const chipClassName = (shown: boolean): string => cn(
  'flex h-7 items-center gap-2 rounded-full border px-3 txt-sub-content',
  shown ? 'border-primary bg-primary/20 text-default-primary' : 'border-elevation-subtle-soft text-default-secondary hover:bg-hover',
);

interface StrengthChipProps {
  strength: PrimaryToPrimaryLinkStrength,
  count: number,
  shown: boolean,
  onToggle: () => void,
}

/** Legend and filter at once: each chip draws its strength's line and counts the links it shows or hides. */
export const StrengthChip: FunctionComponent<StrengthChipProps> = ({ strength, count, shown, onToggle }) => (
  <button type="button" aria-pressed={shown} onClick={onToggle} className={chipClassName(shown)}>
    <StrengthSample strength={strength} />
    <span className={shown ? undefined : 'line-through'}>{getLinkStrengthLabel(strength)}</span>
    <span className="tabular-nums text-default-secondary">{count}</span>
  </button>
);

const sizeLegend = (threshold: ReadonlyArray<PrimaryToPrimaryLinkStrength>): string => {
  const links = thresholdLabel(threshold);
  return t`Bigger: more primary assets fall if it fails, through ${links} links`;
};

const primaryLinkKindLabel = (kind: PrimaryLinkKind): string => {
  switch (kind) {
    case 'depends_on': return t`depends on`;
    case 'requirement': return t`requirement targets`;
    case 'hits': return t`risk scenario targets`;
    case 'breaks': return t`breaks`;
  }
};

const primaryLinkKindSample = (kind: PrimaryLinkKind, requirementInk: string, scenarioInk: string): ReactNode => {
  if (kind === 'depends_on') {
    return <LineSample color={`var(${LINK_COLOR_PROPERTY})`} width={2.4} />;
  }
  return kind === 'requirement' ? <LineSample color={requirementInk} /> : <LineSample color={scenarioInk} width={SCENARIO_LINK_WIDTH} />;
};

export const PrimaryAssetGraphCard: FunctionComponent<PrimaryAssetGraphCardProps> = ({
  organizationId,
  assets,
  keptIds,
  keepsLink,
  hiddenStrengths,
  onHiddenStrengthsChange,
  resourceType: resourceTypeFilter,
  onResourceTypeChange,
  requirementsLayer,
  onRequirementsLayerChange,
  hiddenCriteria,
  onHiddenCriteriaChange,
  focusRequirementId,
  views,
  onShowBlastRadius,
  focusHops,
  focusOn,
  onShowRequirementBlastRadius,
  appliedFilters,
  extraFilters,
  onClearFilters,
  keepsViewInAddress: givenKeepsViewInAddress,
  extraHeight,
  instanceKey,
}) => {
  const keepsViewInAddress = givenKeepsViewInAddress ?? true;
  const trpc = useTRPC();
  const { effectiveTheme } = useTheme();
  const graphKey = focusRequirementId === undefined ? organizationId : `${organizationId}:${focusRequirementId}`;
  const arrangement = useGraphArrangement(
    focusRequirementId === undefined ? 'primary-assets' : 'requirement-primary-assets',
    focusRequirementId ?? organizationId,
  );
  const { view: persistedLayout, setView: persistLayout } = usePersistedView<DependencyGraphView>('primary-asset-graph-layout', 'columns', [...DEPENDENCY_GRAPH_VIEWS]);
  const graphView = useGraphView({
    inAddress: keepsViewInAddress,
    pageFocus: focusOn,
    views: views === undefined ? undefined : ['columns'],
    remembered: views === undefined ? persistedLayout : 'columns',
    rememberView: persistLayout,
  });
  const { selection: ownSelection, setSelection } = graphView;
  const [pickedIds, setPickedIds] = useState<ReadonlyArray<string>>([]);
  const [dismissedPick, setDismissedPick] = useState('');
  const pickKey = pickedIds.join('\n');
  const previewId = pickedIds.length > 1 && dismissedPick === pickKey
    ? null
    : previewedNodeId(pickedIds, ownSelection?.kind === 'node' ? ownSelection.id : null);
  const selection: DependencyGraphSelection | null = pickedIds.length > 1 ? (previewId === null ? null : { kind: 'node', id: previewId }) : ownSelection;
  const closePanel = (): void => {
    setSelection(null);
    setDismissedPick(pickKey);
  };
  const [fadedCategories, setFadedCategories] = useState<ReadonlySet<PrimaryNodeCategory>>(new Set());
  const [fadedLinkKinds, setFadedLinkKinds] = useState<ReadonlySet<PrimaryLinkKind>>(new Set());
  const [hiddenCategories, setHiddenCategories] = useState<ReadonlySet<PrimaryNodeCategory>>(new Set());
  const [focusScope, setFocusScope] = useState<FocusScope | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const failingIds = views === undefined ? graphView.failing : [];
  const reach = graphView.reach;
  const layout = views !== undefined ? 'columns' : graphView.layout;
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [scenariosLayer, setScenariosLayer] = useState(false);
  const scenariosShown = scenariosLayer || focusRequirementId !== undefined;

  const { data: links, isError: isLinksError, refetch: refetchLinks } = useQuery(trpc.assetDependencies.getPrimaryToPrimaryLinksOfOrganization.queryOptions({ organizationId }));
  const { data: scopeRequirements, isError: isRequirementsError, refetch: refetchRequirements } = useQuery(trpc.requirements.getRequirements.queryOptions({ organizationId }));
  const requirements = focusRequirementId === undefined ? scopeRequirements : scopeRequirements?.filter((row) => row.id === focusRequirementId);
  const { data: broken, isError: isBrokenError, refetch: refetchBroken } = useQuery(trpc.requirements.getBrokenRequirementsInScope.queryOptions({ organizationId }, { enabled: requirementsLayer }));
  const { data: scopeScenarios, isError: isScenariosError, refetch: refetchScenarios } = useScopeScenarios(organizationId, scenariosShown);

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

  const isLoaded = links !== undefined && assets !== undefined
    && (!requirementsLayer || (requirements !== undefined && broken !== undefined))
    && (!scenariosShown || scopeScenarios !== undefined);
  const hasFailed = !isLoaded && (isLinksError || isRequirementsError || (requirementsLayer && isBrokenError) || (scenariosShown && isScenariosError));
  const retry = (): void => {
    void refetchLinks();
    void refetchRequirements();
    if (requirementsLayer) {
      void refetchBroken();
    }
    if (scenariosShown) {
      void refetchScenarios();
    }
  };
  const isFramed = isLoaded || hasFailed;
  const graphAreaRef = useRef<HTMLDivElement>(null);
  const [graphHeight, setGraphHeight] = useState(GRAPH_HEIGHT);
  const [graphAspect, setGraphAspect] = useState(2);
  const showsBlastRadius = layout === 'blast' && failingIds.length > 0;
  // Measured rather than summed. The resize this causes measures again,
  // to the same value, so it settles. The blast radius card replaces the area: measuring
  // the detached one reads an empty box and grows the graph past the screen.
  useEffect(() => {
    const area = graphAreaRef.current;
    const card = area?.parentElement;
    if (!isFramed || isFullScreen || showsBlastRadius || area === null || card === null || card === undefined) {
      return;
    }
    const fit = (): void => {
      if (!area.isConnected) {
        return;
      }
      const areaBox = area.getBoundingClientRect();
      const below = card.getBoundingClientRect().bottom - areaBox.bottom;
      const height = measureFitHeight(area, below, PAGE_BOTTOM_GAP, GRAPH_HEIGHT);
      setGraphHeight(height);
      setGraphAspect(roundedAspect(areaBox.width, height));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(card);
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [isFramed, isFullScreen, showsBlastRadius]);

  const keptLinks = linksOfKeptAssets(links ?? [], keptIds, keepsLink);
  const options = links === undefined ? undefined : resourceTypeOptions(keptLinks);
  const resourceType = resolveOptionFilter(resourceTypeFilter, options?.map((option) => option.value), ANY_RESOURCE_TYPE);
  const counts = strengthCounts(filterLinksByResourceType(keptLinks, resourceType));
  const hidden = new Set(hiddenStrengths);
  const hiddenCriterionSet = new Set(hiddenCriteria);
  const brokenBy = new Map((broken ?? []).map((row) => [row.requirementId, row.riskScenarios]));
  const layer = requirementsLayer ? { requirements: requirements ?? [], brokenIds: new Set(brokenBy.keys()), hiddenCriteria: hiddenCriterionSet } : undefined;
  const scenarioLayer = scenariosShown
    ? { scenarios: scopeScenarios ?? [], onlyBreaking: focusRequirementId === undefined ? undefined : new Set([focusRequirementId]) }
    : undefined;
  const model = buildPrimaryAssetGraph(assets ?? [], links ?? [], { keptIds, keepsLink, hiddenStrengths: hidden, resourceType }, layer, scenarioLayer);
  // Laid out with every strength so that a chip fades its links where they are rather than moving the drawing.
  const drawnModel = hidden.size === 0
    ? model
    : buildPrimaryAssetGraph(assets ?? [], links ?? [], { keptIds, keepsLink, hiddenStrengths: new Set(), resourceType }, layer, scenarioLayer);
  const strengthFadedIds = hidden.size === 0 ? undefined : fadedIdsOfPrimary(drawnModel, model);
  const centres = new Set(focusScope?.centreIds ?? []);
  const categoryFaded = fadedCategories.size === 0 ? undefined : categoryFadedIds(drawnModel, fadedCategories, centres);
  const legendHiddenIds = categoryHiddenIds(drawnModel, hiddenCategories, centres);
  const linkFaded = linkKindFadedIds(drawnModel, fadedLinkKinds);
  const fadedIds = categoryFaded === undefined && linkFaded.size === 0
    ? strengthFadedIds
    : new Set([...(strengthFadedIds ?? []), ...(categoryFaded ?? []), ...linkFaded]);
  const toggleLinkKind = (kind: PrimaryLinkKind): void => {
    const next = new Set(fadedLinkKinds);
    if (!next.delete(kind)) {
      next.add(kind);
    }
    setFadedLinkKinds(next);
  };
  const categoryTotals = categoryCounts(drawnModel, centres);
  const toggleCategory = (category: PrimaryNodeCategory): void => {
    const next = new Set(fadedCategories);
    if (!next.delete(category)) {
      next.add(category);
    }
    setFadedCategories(next);
  };
  const toggleHiddenCategory = (category: PrimaryNodeCategory): void => {
    const next = new Set(hiddenCategories);
    if (!next.delete(category)) {
      next.add(category);
    }
    setHiddenCategories(next);
  };
  const categoryRow = (category: PrimaryNodeCategory): Pick<ColumnGraphLegendRow, 'count' | 'faded' | 'hidden' | 'onToggleFaded' | 'actions'> => {
    const isHidden = hiddenCategories.has(category);
    return {
      count: categoryTotals.get(category) ?? 0,
      faded: fadedCategories.has(category),
      hidden: isHidden,
      onToggleFaded: () => toggleCategory(category),
      actions: [{
        id: 'hide',
        label: isHidden ? t`Show` : t`Hide`,
        icon: isHidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />,
        pressed: isHidden,
        onSelect: () => toggleHiddenCategory(category),
      }],
    };
  };
  const pickedFailing = pickedPrimaryAssets(pickedIds, new Set(model.nodes.map((node) => node.id)), Number.POSITIVE_INFINITY);
  const pickedBlock = failSelectionBlock(pickedFailing.length);
  const focusedFailing = pickedPrimaryAssets(focusScope?.centreIds ?? [], new Set(model.nodes.map((node) => node.id)), Number.POSITIVE_INFINITY);
  const switchView = (next: DependencyGraphView): void => {
    if (next === 'blast' && layout !== 'blast') {
      const failing = pickedFailing.length > 0 ? pickedFailing : focusedFailing;
      if (failSelectionBlock(failing.length) === null) {
        graphView.show(failing, focusScope?.hops);
        return;
      }
      if (focusScope !== null) {
        graphView.write({ view: 'blast', reach: focusScope.hops, selected: '' }, 'view');
        return;
      }
    }
    graphView.switchView(next);
  };
  const toolbar: ColumnGraphToolbarSlots<DependencyGraphView> = { views: views ?? dependencyGraphViews(layout, switchView) };
  const previousViewLabel = toolbar.views?.choices.find((choice) => choice.value === graphView.previousView)?.label;
  const { shown: threshold } = useBlastThreshold({ inAddress: keepsViewInAddress });
  const fallCounts = fallingCounts(links ?? [], drawnModel.nodes.map((node) => node.id), new Set(threshold));
  const criteria = criterionCounts(requirements ?? []);

  const neighbourCount = model.nodes.filter((node) => node.outsideFilters).length;
  const requirementCount = model.requirements.length;
  const brokenCount = model.requirements.filter((node) => node.broken).length;
  const counters = !isLoaded
    ? []
    : [
      { id: 'neighbours', count: neighbourCount, label: plural(neighbourCount, { one: '# neighbour outside the filters', other: '# neighbours outside the filters' }) },
      { id: 'requirements', count: requirementsLayer ? requirementCount : 0, label: plural(requirementCount, { one: '# requirement', other: '# requirements' }) },
      { id: 'broken', count: requirementsLayer ? brokenCount : 0, label: plural(brokenCount, { one: '# broken', other: '# broken' }) },
      { id: 'scenarios', count: model.scenarios.length, label: plural(model.scenarios.length, { one: '# risk scenario', other: '# risk scenarios' }) },
      { id: 'unlinked', count: model.unlinkedCount, label: plural(model.unlinkedCount, { one: '# without any link, not drawn', other: '# without any link, not drawn' }) },
    ].filter((counter) => counter.count > 0);

  const selectedNode = selection?.kind === 'node' ? model.nodes.find((node) => node.id === selection.id) : undefined;
  const selectedEdge = selection?.kind === 'edge' ? model.edges.find((edge) => edge.id === selection.id) : undefined;
  const selectedRequirement = selection?.kind === 'node' && model.requirements.some((node) => node.id === selection.id)
    ? requirements?.find((row) => row.id === selection.id)
    : undefined;
  const selectedScenario = selection?.kind === 'node' && model.scenarios.some((node) => node.id === selection.id)
    ? model.scenarios.find((node) => node.id === selection.id)?.scenario
    : undefined;
  const selectedRequirementLink = selection?.kind === 'edge' ? model.requirementLinks.find((link) => link.id === selection.id) : undefined;
  const selectNode = (id: string): void => setSelection({ kind: 'node', id });
  const nameOfPicked = (id: string): string => model.nodes.find((node) => node.id === id)?.asset.name
    ?? model.requirements.find((node) => node.id === id)?.requirement.name
    ?? model.scenarios.find((node) => node.id === id)?.scenario.name ?? '';
  const preview: SelectionPreviewProps | undefined = pickedIds.length > 1 && previewId !== null
    ? { options: pickedIds.map((id) => ({ id, label: nameOfPicked(id) })), value: previewId, onChange: selectNode }
    : undefined;

  const pages = useAssetPages();
  const openAssetActions = useOpenAssetActions();
  const openRequirementActions = useOpenRequirementActions();
  const openScenarioActions = useOpenScenarioActions();
  const nodeActions = (node: PrimaryGraphNode | RequirementGraphNode | ScenarioGraphNode): Array<ColumnGraphNodeAction> => {
    if ('scenario' in node) {
      return openScenarioActions(organizationId, node.id);
    }
    if ('requirement' in node) {
      return openRequirementActions(organizationId, node.id);
    }
    return [
      {
        id: 'blast-radius',
        label: t`Show what falls if it fails (blast radius)`,
        icon: <Zap className="size-4" />,
        onSelect: () => {
          if (views === undefined) {
            graphView.show([node.id], focusScope?.hops);
          } else if (onShowBlastRadius === undefined) {
            pages.showBlastRadius('primary', node.id);
          } else {
            onShowBlastRadius([node.id], focusScope?.hops ?? 'all');
          }
        },
      },
      ...openAssetActions('primary', node.id),
    ];
  };

  const canFail = views === undefined || onShowBlastRadius !== undefined;
  const showFailing = (ids: Array<string>, nextReach: FocusHops = 'all'): void => {
    if (views === undefined) {
      graphView.show(ids, nextReach);
    } else {
      onShowBlastRadius?.(ids, nextReach);
    }
  };
  const failSelection = (nodeIds: ReadonlyArray<string>): Array<ColumnGraphNodeAction> => {
    const failing = pickedPrimaryAssets(nodeIds, new Set(model.nodes.map((node) => node.id)), Number.POSITIVE_INFINITY);
    const block = failSelectionBlock(failing.length);
    return [{
      id: 'fail-selection',
      label: t`Make them fail`,
      icon: <Unplug className="size-4" />,
      onSelect: () => showFailing(failing, focusScope?.hops),
      disabledReason: block === 'none' ? t`Select a primary asset first` : (block === 'too-many' ? t`Select at most five assets` : undefined),
    }];
  };
  const failFocus = (nodeIds: ReadonlyArray<string>, hops: FocusHops): void => {
    if (focusRequirementId !== undefined && nodeIds.includes(focusRequirementId) && onShowRequirementBlastRadius !== undefined) {
      onShowRequirementBlastRadius(hops);
      return;
    }
    const failing = pickedPrimaryAssets(nodeIds, new Set(model.nodes.map((node) => node.id)), MAX_FAILING_ASSETS);
    if (failing.length > 0) {
      showFailing(failing, hops);
    }
  };

  const toggleStrength = (strength: PrimaryToPrimaryLinkStrength): void => {
    const nextHidden = hidden.has(strength)
      ? hiddenStrengths.filter((candidate) => candidate !== strength)
      : PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((candidate) => candidate === strength || hidden.has(candidate));
    onHiddenStrengthsChange(nextHidden);
  };

  const toggleCriterion = (criterion: RequirementCriterion): void => onHiddenCriteriaChange(hiddenCriterionSet.has(criterion)
    ? hiddenCriteria.filter((candidate) => candidate !== criterion)
    : REQUIREMENT_CRITERIA.filter((candidate) => candidate === criterion || hiddenCriterionSet.has(candidate)));

  const pickableAssets = (assets ?? []).map((asset): FailingOption => ({ id: asset.id, name: asset.name, kind: 'primary', level: overallSecurityNeed(asset) }));
  const failingPicker = (
    <FailingAssetPicker
      open={isPickerOpen}
      onOpenChange={setIsPickerOpen}
      options={pickableAssets}
      failingIds={failingIds}
      onFailingIdsChange={(ids) => (ids.length === 0 ? graphView.leave() : graphView.write({ failing: ids }, 'failing'))}
    />
  );
  const addFailingAction: Array<ToolbarAction> = layout === 'blast' && views === undefined
    ? [{ id: 'add-failing', group: 'selection', priority: 5, label: t`Add a failing asset`, icon: <Plus className="size-4" aria-hidden />, onSelect: () => setIsPickerOpen(true) }]
    : [];

  const noType = t`No type`;
  const pickedName = options?.find((option) => option.value === resourceType)?.name ?? null;
  const requirementInk = `var(${REQUIREMENT_INK_PROPERTY[effectiveTheme]})`;
  const scenarioInk = `var(${SCENARIO_INK_PROPERTY})`;

  const filters = {
    sections: [
      ...(extraFilters ?? []),
      strengthFilter({
        id: 'strength',
        title: strengthTitle(),
        countOf: (strength) => counts[strength],
        shown: PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((strength) => !hidden.has(strength)),
        onToggle: toggleStrength,
      }),
      ...((options ?? []).length === 0 ? [] : [resourceTypeSection(options ?? [], resourceType, onResourceTypeChange)]),
      ...(focusRequirementId === undefined
        ? [requirementsLayerFilter(requirements?.length ?? 0, requirementsLayer, requirementInk, () => onRequirementsLayerChange(!requirementsLayer))]
        : []),
      ...(focusRequirementId === undefined
        ? [scenariosLayerFilter(scopeScenarios?.length ?? 0, scenariosLayer, scenarioInk, () => setScenariosLayer(!scenariosLayer))]
        : []),
      ...(requirementsLayer && focusRequirementId === undefined
        ? [criteriaFilter({ counts: criteria, hidden: hiddenCriteria, onToggle: toggleCriterion })]
        : []),
    ],
    alsoActive: fadedCategories.size + hiddenCategories.size,
    onClear: () => {
      setScenariosLayer(false);
      setFadedCategories(new Set());
      setHiddenCategories(new Set());
      onClearFilters();
    },
  };

  const blastPrompt = layout === 'blast' && (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5" style={{ borderBottom: SUBTLE_BORDER }}>
      <Button priority="secondary" onClick={() => setIsPickerOpen(true)}>
        <Trans>Choose a failing asset</Trans>
      </Button>
      <span className="txt-sub-content text-[color:var(--fds-color-filigran-brand-primary)]">
        {pickedBlock === 'too-many'
          ? t`Select at most five assets`
          : <Trans>Choose an asset, or select it in the graph and choose Make them fail, to see its blast radius: what falls if it stops.</Trans>}
      </span>
    </div>
  );

  const legend: ColumnGraphLegendContent = {
    hiddenIds: legendHiddenIds,
    onShowHidden: () => setHiddenCategories(new Set()),
    sections: [
      {
        id: 'levels',
        title: t`Overall level`,
        rows: [
          ...LEGEND_LEVELS.map((level) => ({
            id: level ?? 'none',
            label: overallLevelLabel(level),
            swatch: <span aria-hidden className="size-2.5 rounded-[3px]" style={{ backgroundColor: `var(${overallLevelColorProperty(level)})` }} />,
            ...categoryRow(levelCategory(level)),
          })),
          ...(threshold.length === 0
            ? []
            : [{
              id: 'size',
              label: sizeLegend(threshold),
              swatch: (
                <span aria-hidden className="flex items-end gap-0.5">
                  {SIZE_SAMPLES.map((size) => (
                    <span key={size} className="rounded-[2px] border border-[color:var(--fds-text-default-secondary)]" style={{ width: size, height: size }} />
                  ))}
                </span>
              ),
            }]),
        ],
      },
      ...(model.requirements.length === 0
        ? []
        : [{
          id: 'requirements',
          title: t`Requirements`,
          rows: [
            {
              id: 'requirement',
              label: t`Requirement`,
              swatch: <span aria-hidden className="size-2.5 rounded-[3px] border" style={{ borderColor: requirementInk }} />,
              ...categoryRow('requirement'),
            },
            {
              id: 'broken',
              label: t`Broken by a scenario of the scope`,
              swatch: <span aria-hidden className="size-2.5 rounded-[3px] border outline outline-1 outline-offset-1" style={{ borderColor: BROKEN_INK, outlineColor: BROKEN_INK }} />,
              ...categoryRow('broken'),
            },
          ],
        }]),
      ...(model.scenarios.length === 0
        ? []
        : [{
          id: 'scenarios',
          title: t`Risk scenarios`,
          rows: [{
            id: 'scenario',
            label: t`Risk scenario`,
            swatch: (
              <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: scenarioInk }}>
                {SCENARIO_GLYPH.map((primitive) => (primitive.shape === 'path' ? <path key={primitive.d} d={primitive.d} /> : null))}
              </svg>
            ),
            ...categoryRow('scenario'),
          }],
        }]),
      {
        id: 'links',
        title: t`Links`,
        rows: [
          ...primaryLinkKindCounts(drawnModel).map(({ kind, count }) => ({
            id: kind,
            label: primaryLinkKindLabel(kind),
            swatch: primaryLinkKindSample(kind, requirementInk, scenarioInk),
            count,
            faded: fadedLinkKinds.has(kind),
            onToggleFaded: () => toggleLinkKind(kind),
          })),
          { id: 'arrow', label: t`The arrow points at the dependent, the way an outage travels.` },
          ...(model.scenarios.length > 0 ? [{ id: 'scenario-links', label: t`A red line joins a risk scenario to what it targets and to the requirements it breaks.` }] : []),
          ...(neighbourCount > 0 ? [{ id: 'faded', label: t`Faded: directly linked, outside the filters.` }] : []),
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
        <PrimaryAssetGraph
          model={drawnModel}
          fadedIds={fadedIds}
          selection={selection}
          onPick={setPickedIds}
          onSelect={setSelection}
          fitSignal={fitSignal}
          arrangement={arrangement}
          instanceKey={instanceKey}
          isFullScreen={isFullScreen}
          onToggleFullScreen={() => {
            setIsFullScreen((current) => !current);
            setFitSignal((signal) => signal + 1);
          }}
          height={isFullScreen ? undefined : graphHeight + (extraHeight ?? 0)}
          viewKey={`primary-asset-graph:${graphKey}`}
          aspect={isFullScreen ? roundedAspect(window.innerWidth, window.innerHeight) : graphAspect}
          nodeActions={nodeActions}
          selectionActions={canFail ? failSelection : undefined}
          allLinks={links ?? []}
          fallCounts={fallCounts}
          threshold={threshold}
          layout={layout === 'layered' ? 'layered' : 'free'}
          toolbar={{ ...toolbar, counters, legend, filters, actions: [...addFailingAction, ...(toolbar.actions ?? [])] }}
          onFocusBlastRadius={canFail || (focusRequirementId !== undefined && onShowRequirementBlastRadius !== undefined) ? failFocus : undefined}
          focusHops={{
            ...focusHops,
            centres: graphView.centres,
            onFocusChange: (scope, dropped) => {
              setFocusScope(scope);
              graphView.onFocusChange(scope, dropped);
            },
          }}
          focusOn={focusOn}
          keepsStateAs={`primary-assets:${graphKey}`}
          status={{
            emptyState: (
              <p className="text-default-secondary">
                {(links ?? []).length === 0
                  ? <Trans>No dependency is declared between the primary assets of this risk scope.</Trans>
                  : <Trans>No dependency between primary assets matches the filters.</Trans>}
              </p>
            ),
            failure: hasFailed
              ? { title: t`Failed to load the dependencies`, description: t`An error occurred while reading the dependencies between the primary assets. Please try again.`, onRetry: retry }
              : undefined,
          }}
          imageCaption={() => primaryAssetGraphImageCaption(model, {
            requirementName: focusRequirementId === undefined ? undefined : requirements?.[0]?.name,
            filters: [
              ...(appliedFilters ?? []),
              ...primaryAssetGraphFilterLines({
                hiddenStrengths,
                resourceTypeName: resourceType === ANY_RESOURCE_TYPE ? null : (pickedName ?? noType),
                hiddenCriteria: requirementsLayer && focusRequirementId === undefined ? hiddenCriteria : [],
              }),
            ],
          })}
        />
        {selectedNode !== undefined && (
          <PrimaryAssetGraphNodePanel
            node={selectedNode}
            drawnLinkIds={new Set(model.edges.flatMap((edge) => edge.links.map((link) => link.id)))}
            scope={{ links: links ?? [], assetNames: new Map((assets ?? []).map((asset) => [asset.id, asset.name])) }}
            organizationId={organizationId}
            requirementsAtStake={requirementsLayer ? requirementsAtStake(model, selectedNode.id) : undefined}
            preview={preview}
            onSelectNode={selectNode}
            onClose={closePanel}
          />
        )}
        {selectedEdge !== undefined && (
          <PrimaryAssetGraphEdgePanel
            edge={selectedEdge}
            model={model}
            onSelectNode={selectNode}
            onClose={() => setSelection(null)}
          />
        )}
        {selectedRequirement !== undefined && (
          <RequirementPanel
            key={selectedRequirement.id}
            requirement={selectedRequirement}
            breakingScenarios={brokenBy.get(selectedRequirement.id) ?? []}
            primaryAssets={assets ?? []}
            organizationId={organizationId}
            onSelectPrimaryAsset={selectNode}
            preview={preview}
            onClose={closePanel}
          />
        )}
        {selectedScenario !== undefined && (
          <ScenarioPanel
            key={selectedScenario.id}
            scenario={selectedScenario}
            linked={{
              assets: model.scenarioLinks.filter((link) => link.scenarioId === selectedScenario.id && link.kind === 'hits')
                .map((link) => ({ id: link.source, name: nameOfPicked(link.source) })),
              requirements: model.scenarioLinks.filter((link) => link.scenarioId === selectedScenario.id && link.kind === 'breaks')
                .map((link) => ({ id: link.source, name: nameOfPicked(link.source) })),
            }}
            organizationId={organizationId}
            onSelectNode={selectNode}
            preview={preview}
            onClose={closePanel}
          />
        )}
        {selectedRequirementLink !== undefined && (
          <RequirementLinkPanel
            link={selectedRequirementLink}
            model={model}
            onSelectNode={selectNode}
            onClose={() => setSelection(null)}
          />
        )}
      </div>
    );
  })();

  if (showsBlastRadius) {
    const blastRadiusCard = (
      <BlastRadiusCard
        organizationId={organizationId}
        failingIds={failingIds}
        reach={reach}
        onFailingIdsChange={(ids) => graphView.write({ failing: ids }, 'failing')}
        onLeave={graphView.leave}
        previousViewLabel={previousViewLabel}
        toolbar={toolbar}
        keepsViewInAddress={keepsViewInAddress}
        instanceKey={instanceKey}
      />
    );
    return <GraphHistoryContext value={graphView.history}>{blastRadiusCard}</GraphHistoryContext>;
  }

  const card = (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      {blastPrompt}
      {body}
      {failingPicker}
    </Paper>
  );
  return <GraphHistoryContext value={graphView.history}>{card}</GraphHistoryContext>;
};
