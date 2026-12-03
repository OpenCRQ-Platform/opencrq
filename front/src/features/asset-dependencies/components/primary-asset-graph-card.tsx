import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SECURITY_NEED_LEVELS } from '@app/module/client';
import { Paper, Spinner, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, Plus, Zap } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { RequirementCriterion } from '../../requirements/requirements-utils';
import type { DependencyGraphSelection } from '../dependency-graph-utils';
import type { ColumnGraphFocusHopsProps, ColumnGraphNodeAction, ColumnGraphSelectionContext } from '../../../components/shared/column-graph';
import type { FocusHops, FocusScope } from '../../../components/shared/column-graph-focus-hops-utils';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import type { PrimaryGraphAsset, PrimaryGraphLink, PrimaryGraphNode, PrimaryLinkKind, PrimaryNodeCategory, RequirementGraphNode, ScenarioGraphNode } from '../primary-asset-graph-utils';
import type { FailingOption } from '../blast-scenario-utils';
import type { DependencyGraphView } from '../graph-view-options';
import type { ColumnGraphFilterSection } from '../../../components/shared/column-graph-filters-utils';
import type { ColumnGraphLegendContent, ColumnGraphLegendRow } from '../../../components/shared/column-graph-legend';
import type { ColumnGraphToolbarSlots, ToolbarAction } from '../../../components/shared/column-graph-toolbar';
import { previewedNodeId } from '../../../components/shared/column-graph-selection-utils';
import { DEPENDENCY_GRAPH_VIEWS } from '../graph-view-options';
import { useGraphView } from '../use-graph-view';
import { GraphHistoryContext } from '../../../components/shared/graph-history';
import { usePersistedView } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { useTheme } from '../../../providers/theme-provider';
import { cn, resolveHidden, toggleHidden } from '../../../utils';
import { overallSecurityNeed } from '../../primary-assets/primary-asset-fields-utils';
import { RequirementPanel } from '../../requirements/components/requirement-panel';
import { scenariosLayerFilter } from '../../risk-scenarios/graph/scenario-layer-filter';
import { LINK_INK } from '../../../components/shared/column-graph-paint';
import { cssGraphColor } from '../../../components/shared/graph-entity-paint';
import { GraphEntityTypeSwatch, useEntityTypeInk } from '../../../components/shared/graph-entity-swatch';
import { NEUTRAL_READING, useGraphReading } from '../../../components/shared/graph-reading';
import { useGraphLayered } from '../../../components/shared/graph-layered';
import { offeredColorScales, offeredRings, offeredSizeScales, readingLegendSections, readingToolbarAction } from '../../../components/shared/graph-reading-controls';
import { BADGE_TONE_COLOR } from '../../../components/shared/graph-badges';
import { useGraphActionContext } from '../../../components/shared/use-graph-action-context';
import { REQUIREMENT_TYPE } from '../../requirements/requirement-entity-type';
import { RISK_SCENARIO_TYPE } from '../../risk-scenarios/graph/scenario-entity-type';
import { PRIMARY_ASSET_TYPE } from '../asset-entity-types';
import { ScenarioPanel } from '../../risk-scenarios/graph/scenario-panel';
import { useScopeScenarios } from '../../risk-scenarios/graph/use-scope-scenarios';
import { REQUIREMENT_CRITERIA } from '../../requirements/requirements-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { buildPrimaryAssetGraph, categoryCounts, categoryFadedIds, categoryHiddenIds, criterionCounts, fadedIdsOfPrimary, levelCategory, linkKindFadedIds, linksOfKeptAssets, primaryLinkKindCounts, requirementsAtStake, strengthCounts } from '../primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE, dropHiddenResourceTypes, filterLinksByResourceType, resourceTypeOptions } from '../primary-to-primary-links-utils';
import { useBlastThreshold } from '../blast-radius-threshold';
import { failSelectionBlock, fallingCounts, pickedPrimaryAssets } from '../blast-radius-utils';
import { useAssetPages } from '../hooks/use-asset-pages';
import { useGraphArrangement } from '../use-graph-arrangement';
import { measureFitHeight } from '../../../components/shared/graph-fit-height';
import { overallLevelColorProperty, overallLevelLabel, PrimaryAssetGraph } from './primary-asset-graph';
import { primaryAssetGraphFilterLines, primaryAssetGraphImageCaption } from './primary-asset-graph-image-caption';
import { PrimaryAssetGraphEdgePanel, PrimaryAssetGraphNodePanel, RequirementLinkPanel, ScenarioLinkPanel } from './primary-asset-graph-panels';
import { BlastRadiusCard } from './blast-radius-card';
import { LineSample } from './dependency-graph-legend';
import { FailingAssetPicker } from './failing-asset-picker';
import { criteriaFilter, requirementsLayerFilter, resourceTypeFilter as resourceTypeSection, strengthFilter, StrengthSample, strengthTitle } from './graph-filter-sections';

/** The least the graph is given: the card grows to end with the first screen. */
const GRAPH_HEIGHT = 460;
const PAGE_BOTTOM_GAP = 24;
/** Rounded, so a resize of a few pixels does not lay the graph out again. */
const roundedAspect = (width: number, height: number): number => Math.round((width / Math.max(1, height)) * 10) / 10;

const LEGEND_LEVELS: Array<SecurityNeedLevel | null> = [...[...SECURITY_NEED_LEVELS].reverse(), null];
const PRIMARY_LINK_TYPES = ['primary_dependency'];

interface PrimaryAssetGraphCardProps {
  organizationId: string,
  /** Every primary asset of the risk scope, `undefined` while they load. */
  assets: ReadonlyArray<PrimaryGraphAsset> | undefined,
  keptIds: ReadonlySet<string>,
  /** Draws exactly the links it accepts, for a graph scoped to one concern of a page. */
  keepsLink?: (link: PrimaryGraphLink) => boolean,
  hiddenStrengths: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  onHiddenStrengthsChange: (hiddenStrengths: Array<PrimaryToPrimaryLinkStrength>) => void,
  hiddenResourceTypes: ReadonlyArray<string>,
  onHiddenResourceTypesChange: (hiddenResourceTypes: Array<string>) => void,
  /** The one type an older address kept alone, which stands for every other type hidden until `hiddenResourceTypes` is written. */
  legacyResourceType?: string,
  requirementsLayer: boolean,
  onRequirementsLayerChange: (requirementsLayer: boolean) => void,
  hiddenCriteria: ReadonlyArray<RequirementCriterion>,
  onHiddenCriteriaChange: (hiddenCriteria: Array<RequirementCriterion>) => void,
  /** Draws this requirement alone, its layer always on, for a page about it. */
  focusRequirementId?: string,
  /** The primary asset a page about it shows the graph on; a page about a requirement marks `focusRequirementId`. */
  pageAssetId?: string,
  /** One section of a page among others: the card lays its graph out by the forces only and leaves the blast radius to `onShowBlastRadius`, or to the asset's page. */
  inSection?: boolean,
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
  'flex h-7 items-center gap-2 rounded-full border px-3',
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
  <Text as="button" variant="content-compact" type="button" aria-pressed={shown} onClick={onToggle} className={chipClassName(shown)}>
    <StrengthSample strength={strength} />
    <span className={shown ? undefined : 'line-through'}>{getLinkStrengthLabel(strength)}</span>
    <span className="tabular-nums text-default-secondary">{count}</span>
  </Text>
);

const primaryLinkKindLabel = (kind: PrimaryLinkKind): string => {
  switch (kind) {
    case 'depends_on': return t`depends on`;
    case 'requirement': return t`requirement targets`;
    case 'hits': return t`risk scenario targets`;
    case 'breaks': return t`breaks`;
  }
};

const primaryLinkKindSample = (): ReactNode => <LineSample color={LINK_INK} />;

export const PrimaryAssetGraphCard: FunctionComponent<PrimaryAssetGraphCardProps> = ({
  organizationId,
  assets,
  keptIds,
  keepsLink,
  hiddenStrengths,
  onHiddenStrengthsChange,
  hiddenResourceTypes: givenHiddenResourceTypes,
  onHiddenResourceTypesChange,
  legacyResourceType,
  requirementsLayer,
  onRequirementsLayerChange,
  hiddenCriteria,
  onHiddenCriteriaChange,
  focusRequirementId,
  pageAssetId,
  inSection: givenInSection,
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
  const inSection = givenInSection ?? false;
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
    layouts: inSection ? ['columns'] : undefined,
    remembered: inSection ? 'columns' : persistedLayout,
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
  const failingIds = inSection ? [] : graphView.failing;
  const reach = graphView.reach;
  const layout = inSection ? 'columns' : graphView.layout;
  const layeredByGraph = useGraphLayered(instanceKey) && inSection;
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
  const resourceTypeIds = options?.map((option) => option.value);
  const hiddenResourceTypes = resolveHidden(givenHiddenResourceTypes, legacyResourceType === ANY_RESOURCE_TYPE ? undefined : legacyResourceType, resourceTypeIds);
  const counts = strengthCounts(dropHiddenResourceTypes(keptLinks, hiddenResourceTypes));
  const hidden = new Set(hiddenStrengths);
  const hiddenCriterionSet = new Set(hiddenCriteria);
  const brokenBy = new Map((broken ?? []).map((row) => [row.requirementId, row.riskScenarios]));
  const layer = requirementsLayer ? { requirements: requirements ?? [], brokenIds: new Set(brokenBy.keys()), hiddenCriteria: hiddenCriterionSet } : undefined;
  const scenarioLayer = scenariosShown
    ? { scenarios: scopeScenarios ?? [], onlyBreaking: focusRequirementId === undefined ? undefined : new Set([focusRequirementId]) }
    : undefined;
  const model = buildPrimaryAssetGraph(assets ?? [], links ?? [], { keptIds, keepsLink, hiddenStrengths: hidden, hiddenResourceTypes }, layer, scenarioLayer);
  // Laid out with every strength so that a chip fades its links where they are rather than moving the drawing.
  const drawnModel = hidden.size === 0
    ? model
    : buildPrimaryAssetGraph(assets ?? [], links ?? [], { keptIds, keepsLink, hiddenStrengths: new Set(), hiddenResourceTypes }, layer, scenarioLayer);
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
  const toolbar: ColumnGraphToolbarSlots = inSection
    ? {}
    : { layered: { on: layout === 'layered', onChange: (on) => graphView.switchView(on ? 'layered' : 'columns') } };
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
      { id: 'unlinked', count: drawnModel.unlinkedCount, label: plural(drawnModel.unlinkedCount, { one: '# without any link, not drawn', other: '# without any link, not drawn' }) },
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
  const selectedScenarioLink = selection?.kind === 'edge' ? model.scenarioLinks.find((link) => link.id === selection.id) : undefined;
  const selectNode = (id: string): void => setSelection({ kind: 'node', id });
  const nameOfPicked = (id: string): string => model.nodes.find((node) => node.id === id)?.asset.name
    ?? model.requirements.find((node) => node.id === id)?.requirement.name
    ?? model.scenarios.find((node) => node.id === id)?.scenario.name ?? '';
  const preview: SelectionPreviewProps | undefined = pickedIds.length > 1 && previewId !== null
    ? { options: pickedIds.map((id) => ({ id, label: nameOfPicked(id) })), value: previewId, onChange: selectNode }
    : undefined;

  const pages = useAssetPages();
  const actionContext = useGraphActionContext({ surface: 'primary-assets', organizationId, currentId: focusRequirementId });
  const { reading, set: setReading } = useGraphReading(`primary-assets:${graphKey}`, NEUTRAL_READING);
  const nodeActions = (node: PrimaryGraphNode | RequirementGraphNode | ScenarioGraphNode): Array<ColumnGraphNodeAction> => {
    if ('scenario' in node || 'requirement' in node) {
      return [];
    }
    return [
      {
        id: 'blast-radius',
        label: t`Show what falls if it fails (blast radius)`,
        icon: <Zap className="size-4" />,
        onSelect: () => {
          if (!inSection) {
            graphView.show([node.id], focusScope?.hops);
          } else if (onShowBlastRadius === undefined) {
            pages.showBlastRadius('primary', node.id);
          } else {
            onShowBlastRadius([node.id], focusScope?.hops ?? 'all');
          }
        },
      },
    ];
  };

  const canFail = !inSection || onShowBlastRadius !== undefined;
  const showFailing = (ids: Array<string>, nextReach: FocusHops = 'all'): void => {
    if (!inSection) {
      graphView.show(ids, nextReach);
    } else {
      onShowBlastRadius?.(ids, nextReach);
    }
  };
  const failSelection = (nodeIds: ReadonlyArray<string>, { hops }: ColumnGraphSelectionContext): Array<ColumnGraphNodeAction> => {
    const failing = pickedPrimaryAssets(nodeIds, new Set(model.nodes.map((node) => node.id)), Number.POSITIVE_INFINITY);
    const block = failSelectionBlock(failing.length);
    const requirementFalls = focusRequirementId !== undefined && nodeIds.includes(focusRequirementId) && onShowRequirementBlastRadius !== undefined;
    return [{
      id: 'fail-selection',
      label: t`What falls if they fail`,
      icon: <Zap className="size-4" />,
      onSelect: () => (requirementFalls ? onShowRequirementBlastRadius(hops ?? 'all') : showFailing(failing, hops ?? undefined)),
      disabledReason: requirementFalls || block === null
        ? undefined
        : (block === 'none' ? t`Select a primary asset first` : t`Select at most five assets`),
    }];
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
  const addFailingAction: Array<ToolbarAction> = inSection
    ? []
    : [{ id: 'add-failing', group: 'create', priority: 5, label: t`Add a failing asset`, icon: <Plus className="size-4" aria-hidden />, onSelect: () => setIsPickerOpen(true) }];

  const noType = t`No type`;
  const hiddenTypeNames = (options ?? []).filter((option) => hiddenResourceTypes.includes(option.value)).map((option) => option.name ?? noType);
  const requirementInk = useEntityTypeInk(REQUIREMENT_TYPE);
  const scenarioInk = useEntityTypeInk(RISK_SCENARIO_TYPE);
  const drawnTypes = [
    PRIMARY_ASSET_TYPE,
    ...(drawnModel.requirements.length === 0 ? [] : [REQUIREMENT_TYPE]),
    ...(drawnModel.scenarios.length === 0 ? [] : [RISK_SCENARIO_TYPE]),
  ];
  const colorScales = offeredColorScales(PRIMARY_LINK_TYPES);
  const sizeScales = offeredSizeScales(drawnTypes);
  const readingAction = readingToolbarAction(colorScales, sizeScales, reading, setReading, {
    disabledReason: layout === 'layered' || layeredByGraph ? t`Only the forces place the nodes by weight` : undefined,
  });
  const ringSections = readingLegendSections(
    offeredRings(drawnTypes).filter((ring) => !ring.id.startsWith(`${PRIMARY_ASSET_TYPE}:`)),
    colorScales.find((scale) => scale.id === reading.linkColor),
    sizeScales.find((scale) => scale.id === reading.nodeSize),
    effectiveTheme,
  );
  const brokenInk = cssGraphColor(BADGE_TONE_COLOR.error, effectiveTheme);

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
      ...((options ?? []).length === 0
        ? []
        : [resourceTypeSection(
          options ?? [],
          hiddenResourceTypes,
          (value) => filterLinksByResourceType(keptLinks, value).length,
          (value) => onHiddenResourceTypesChange(toggleHidden(hiddenResourceTypes, resourceTypeIds ?? [], value)),
        )]),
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

  const legend: ColumnGraphLegendContent = {
    hiddenIds: legendHiddenIds,
    onShowHidden: () => setHiddenCategories(new Set()),
    sections: [
      {
        id: 'levels',
        title: t`Primary asset: Overall level`,
        rows: LEGEND_LEVELS.map((level) => ({
          id: level ?? 'none',
          label: overallLevelLabel(level),
          swatch: <span aria-hidden className="mx-1 size-3 shrink-0 rounded-[3px] border-[3px]" style={{ borderColor: `var(${overallLevelColorProperty(level)})` }} />,
          ...categoryRow(levelCategory(level)),
        })),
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
              swatch: <GraphEntityTypeSwatch type={REQUIREMENT_TYPE} />,
              ...categoryRow('requirement'),
            },
            {
              id: 'broken',
              label: t`Broken by a scenario of the scope`,
              swatch: <span aria-hidden className="mx-1.5 size-2 shrink-0 rounded-full" style={{ backgroundColor: brokenInk }} />,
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
            swatch: <GraphEntityTypeSwatch type={RISK_SCENARIO_TYPE} />,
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
            swatch: primaryLinkKindSample(),
            count,
            faded: fadedLinkKinds.has(kind),
            onToggleFaded: () => toggleLinkKind(kind),
          })),
          { id: 'arrow', label: t`The arrow points at the dependent, the way an outage travels.` },
          ...(neighbourCount > 0 ? [{ id: 'faded', label: t`Faded: directly linked, outside the filters.` }] : []),
        ],
      },
      ...ringSections,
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
          markedNodeId={focusRequirementId ?? pageAssetId}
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
          toolbar={{ ...toolbar, counters, legend, filters, actions: [...addFailingAction, ...(toolbar.actions ?? []), ...(readingAction === null ? [] : [readingAction])] }}
          reading={reading}
          actionContext={actionContext}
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
                hiddenResourceTypeNames: hiddenTypeNames,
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
        {selectedScenarioLink !== undefined && (
          <ScenarioLinkPanel
            link={selectedScenarioLink}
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
        previousViewLabel={graphView.previousView === null ? undefined : t`Graph view`}
        keepsViewInAddress={keepsViewInAddress}
        instanceKey={instanceKey}
      />
    );
    return <GraphHistoryContext value={graphView.history}>{blastRadiusCard}</GraphHistoryContext>;
  }

  const card = (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      {body}
      {failingPicker}
    </Paper>
  );
  return <GraphHistoryContext value={graphView.history}>{card}</GraphHistoryContext>;
};
