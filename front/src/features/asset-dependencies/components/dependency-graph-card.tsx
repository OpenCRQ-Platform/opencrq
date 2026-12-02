import { Button, Paper, Spinner, Text, Icon, Skeleton, SkeletonGroup } from '@filigran/design-system';
import { Skeleton, toast } from '@filigran/ui';
import { msg, plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ColumnGraphFilters, ColumnGraphFilterSection } from '../../../components/shared/column-graph-filters-utils';
import type { ColumnGraphFailure } from '../../../components/shared/column-graph-notice';
import type { ColumnGraphToolbarSlots, ToolbarAction } from '../../../components/shared/column-graph-toolbar';
import type { GraphRequirement, GraphRiskScenario } from '../../risk-scenarios/graph/scenario-graph-utils';
import { DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { ChevronsDownUp, ChevronsUpDown, Link2, TextSearch, Trash2, UnfoldHorizontal, UnfoldVertical, Unplug, Zap } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { ColumnGraphArrangement, ColumnGraphFocusHopsProps, ColumnGraphLinkDrawing, ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { GraphReading } from '../../../components/shared/graph-reading';
import type { DependencyGraphCaptionTag } from './dependency-graph';
import type { LegendBadge } from './dependency-graph-legend';
import type { FocusHops, FocusScope } from '../../../components/shared/column-graph-focus-hops-utils';
import type { SelectionPreviewProps } from '../../../components/shared/selection-preview';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode, DependencyGraphSelection, DrawnEdge, GraphGrammar } from '../dependency-graph-utils';
import type { AssetPageKind } from '../hooks/use-asset-pages';
import type { NodeTypeKey } from '../dependency-graph-legend-utils';
import type { EditedSupportToPrimaryLink } from './support-to-primary-link-edit-sheet';
import type { DeclaredDependency } from './declare-dependency-drawer';
import type { DrawnDependency } from '../drawn-dependency-utils';
import { isFoldGroupId, nextPageSize } from '../supporting-asset-folds-utils';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../components/ui/select';
import { measureFitHeight } from '../../../components/shared/graph-fit-height';
import { useTRPC } from '../../../lib';
import { formatNumber } from '../../../utils/format-number';
import {
  criticalityRingProperty,
  dependencyHighlights,
  drawnEdges,
  fadedIdsOf,
  focusOnNode,
  isDeletableLink,
  isMutualEdge,
} from '../dependency-graph-utils';
import { addScenarioLayer, fadedScenarioIds } from '../dependency-graph-scenario-utils';
import { RequirementPanel } from '../../risk-scenarios/graph/requirement-panel';
import { ScenarioPanel } from '../../risk-scenarios/graph/scenario-panel';
import {
  fadedFacetIds,
  fadedLinkKindIds,
  fadedTypeIds,
  groupTypes,
  hiddenTypeIds,
  isTypeGroupId,
  legendTypes,
  linkKindCounts,
  linkKindKeyId,
  nodeTypeKey,
} from '../dependency-graph-legend-utils';
import { GraphEntitySwatch } from '../../../components/shared/graph-entity-swatch';
import { badgeColor, badgesOfNode } from '../../../components/shared/graph-badges';
import { graphEntityType } from '../../../components/shared/graph-entity-types';
import { cssGraphColor } from '../../../components/shared/graph-entity-paint';
import { AGGREGATE_NODE, GROUP_NODE, INTERNET_EXPOSURE_LINK, isTechnicalNode } from '../../../components/shared/graph-technical-nodes';
import { NEUTRAL_READING, useGraphReading } from '../../../components/shared/graph-reading';
import { offeredColorScales, offeredRings, offeredSizeScales, readingLegendSections, readingToolbarAction } from '../../../components/shared/graph-reading-controls';
import { useGraphActionContext } from '../../../components/shared/use-graph-action-context';
import { getAssetCriticalityLabel } from '../../../utils';
import { GLYPHS, LIFT_GLYPH } from '../dependency-graph-painter';
import { PRIMARY_ASSET_TYPE, SUPPORTING_ASSET_TYPE } from '../asset-entity-types';
import { useTheme } from '../../../providers/theme-provider';
import { useAssetPages } from '../hooks/use-asset-pages';
import { canDrawDependencyAt, isDependencyDrawn, planDrawnDependency } from '../drawn-dependency-utils';
import { failSelectionBlock, MAX_FAILING_ASSETS, pickedPrimaryAssets } from '../blast-radius-utils';
import { GraphHistoryContext, useGraphHistory } from '../../../components/shared/graph-history';
import { previewedNodeId } from '../../../components/shared/column-graph-selection-utils';
import { PrimaryAssetPanel } from './primary-asset-graph-panels';
import { DeclareDependencyDrawer } from './declare-dependency-drawer';
import { GapIcon } from '../../../components/ui/gap-icon';
import { DependencyGraph } from './dependency-graph';
import { dependencyGraphImageCaption } from './dependency-graph-image-caption';
import { dependencyGraphLegend, legendLinkLabel } from './dependency-graph-legend';
import { DependencyGraphLinkCard } from './dependency-graph-link-card';
import { DependencyGraphPanel } from './dependency-graph-panel';
import { ManagePrimaryAssetDependenciesDrawer, ManageSupportingAssetDependenciesDrawer } from './manage-dependencies-drawer';
import { SupportToPrimaryLinkEditSheet } from './support-to-primary-link-edit-sheet';
import { useFoldExpansion } from './use-fold-expansion';
import { DependencyGroupPanel } from './dependency-group-panel';
import { ExpandFoldedDialog } from './expand-folded-dialog';

/** The least the graph is given: the card grows to end with the first screen. */
const GRAPH_HEIGHT = 460;
/** Past the doorbell's delivery and a refetch of the graph, a declared link it still lacks is off its chain. */
const OFF_CHAIN_NOTICE_MS = 6000;
const PAGE_BOTTOM_GAP = 24;
/** Every depth, since an aggregate node raises it one level at a time and the select has to show it. */
const DEPTH_OPTIONS = Array.from({ length: DEPENDENCY_GRAPH_MAX_DEPTH }, (_, index) => index + 1);
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const SUBTLE_BORDER = '1px solid var(--fds-border-elevation-subtle-soft)';

interface DependencyGraphDepthSelectProps {
  depth: number,
  onDepthChange: (depth: number) => void,
}

interface DependencyGraphCardProps extends DependencyGraphDepthSelectProps {
  /** `null` while the graph loads for the first time, or when it failed: `failure` then says so. */
  model: DependencyGraphModel | null,
  /** The model is the one of an earlier request while a new one runs: the drawing stays and a thin bar runs along the toolbar. */
  isRefreshing?: boolean,
  /** Keeps the frame, with the canvas saying what failed, where `model` would otherwise spin for ever. */
  failure?: ColumnGraphFailure,
  /**
   * The part of `model` the filters keep, counted and said in words: the rest stays drawn, faded, so
   * nothing moves when a filter changes. All of it by default.
   */
  kept?: DependencyGraphModel | null,
  /** Said, with the action it offers, over the empty canvas when the model holds no link, or no node at all with `drawsUnlinkedNodes`. */
  emptyState: ReactNode,
  /** Draws the nodes of a model that holds no link yet, rather than the empty state. */
  drawsUnlinkedNodes?: boolean,
  /** The asset whose page holds the graph. */
  currentAssetId?: string,
  /** Haloes that asset and names the halo in the legend, for a graph it does not root. */
  marksCurrentAsset?: boolean,
  /** The "i" of an asset's impact and of a link's share of the attack, on the Targets graph alone. */
  impactExplanations?: {
    asset: (assetId: string) => ReactNode,
    link: (link: DependencyGraphEdge) => ReactNode,
  },
  /** The access relations draw each asset's criticality band, which the dependencies leave to the panel. */
  grammar?: GraphGrammar,
  /** Left off where every supporting asset has to stay drawn, as in a graph the reader links assets on. */
  foldsByType?: boolean,
  layout?: 'free' | 'layered',
  arrangement?: ColumnGraphArrangement,
  /** Where the reader can write dependencies: a link drawn from an asset to another declares one. */
  declaresDependencies?: boolean,
  toolbar?: ColumnGraphToolbarSlots,
  filters?: ColumnGraphFilters,
  /** Where the page can show a blast radius in its own frame: opens it for these assets. Left out, the action leads to the asset's page. */
  blastRadius?: { show: (assetIds: Array<string>, reach: FocusHops) => void },
  focusHops?: ColumnGraphFocusHopsProps,
  focusOn?: ReadonlyArray<string>,
  /** Keeps what the reader centred on and picked, for a return from another view of the page. */
  keepsStateAs?: string,
  /**
   * The risk scenarios to draw beside the primary assets they target. Left out, no scenario is drawn.
   * `requirements` are drawn once, linked from the scenarios drawn that break them.
   */
  scenarioLayer?: {
    scenarios: ReadonlyArray<GraphRiskScenario>,
    organizationId: string,
    requirements?: ReadonlyArray<GraphRequirement>,
  },
  /** Where the page keeps the selection, in its address: the card keeps its own when left out. */
  selected?: { value: DependencyGraphSelection | null, onChange: (selection: DependencyGraphSelection | null) => void },
  /** `false` for a card sharing its page with others: `selected` and the focus's centres given by the page are ignored. */
  keepsViewInAddress?: boolean,
  /** Pixels added to the height the graph fits the screen with, for a card the reader dragged taller. */
  extraHeight?: number,
  /**
   * Names this card among the others of its page, so that its display choices, its view and its
   * hidden nodes are its own: required where the page holds several graphs.
   */
  instanceKey?: string,
  /** What the links' colour and the nodes' size carry until the reader chooses: neutral and uniform when left out. */
  readingDefaults?: GraphReading,
}

export const DependencyGraphDepthSelect: FunctionComponent<DependencyGraphDepthSelectProps> = ({ depth, onDepthChange }) => (
  <Select value={String(depth)} onValueChange={(value) => onDepthChange(Number(value))}>
    <SelectTrigger className="w-[180px]" aria-label={t`Graph depth`}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      {DEPTH_OPTIONS.map((option) => (
        <SelectItem key={option} value={String(option)}>
          {plural(option, { one: '# level', other: '# levels' })}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

const EMPTY_MODEL: DependencyGraphModel = { nodes: [], links: [], hiddenAssetCount: 0 };

/** Holds the loaded card's footprint, so the page does not jump when the graph arrives. */
const DependencyGraphPlaceholder: FunctionComponent<{ isFullScreen: boolean, height: number, grammar: GraphGrammar }> = ({ isFullScreen, height, grammar }) => {
  const loadingLabel = grammar === 'access_relations' ? t`Loading the access relations` : t`Loading the dependency graph`;
  return (
    // One region, announced once; the line under the spinner shows the same words to sighted readers.
    <SkeletonGroup loading label={loadingLabel} className="contents">
      <div className="flex items-center gap-2 px-4 py-2.5">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-4 w-20" />
      </div>
      <div
        className={`flex flex-col items-center justify-center gap-3 ${isFullScreen ? 'min-h-0 flex-1' : ''}`}
        style={isFullScreen ? undefined : { height }}
      >
        <Spinner size="xl" />
        <Text as="span" variant="content-compact" aria-hidden className="text-default-secondary">{loadingLabel}</Text>
      </div>
      <div className="flex items-center gap-6 px-4 py-2.5" style={{ borderTop: SUBTLE_BORDER }}>
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-4 w-40" />
      </div>
    </SkeletonGroup>
  );
};

/** The model has to keep its identity across renders: the graph hands it to a simulation that owns its nodes. */
export const DependencyGraphCard: FunctionComponent<DependencyGraphCardProps> = ({
  model: loadedModel,
  isRefreshing,
  failure,
  kept,
  depth,
  onDepthChange,
  emptyState,
  drawsUnlinkedNodes,
  currentAssetId,
  marksCurrentAsset,
  impactExplanations,
  grammar,
  foldsByType,
  layout,
  arrangement,
  declaresDependencies,
  toolbar,
  filters,
  blastRadius,
  focusHops,
  focusOn,
  keepsStateAs,
  scenarioLayer,
  selected: givenSelection,
  keepsViewInAddress: givenKeepsViewInAddress,
  extraHeight,
  instanceKey,
  readingDefaults,
}) => {
  const keepsViewInAddress = givenKeepsViewInAddress ?? true;
  const history = useGraphHistory();
  const model = loadedModel ?? (failure === undefined ? null : EMPTY_MODEL);
  const trpc = useTRPC();
  const { effectiveTheme } = useTheme();
  const addressedSelection = keepsViewInAddress ? givenSelection : undefined;
  const [localSelection, setLocalSelection] = useState<DependencyGraphSelection | null>(null);
  const ownSelection = addressedSelection === undefined ? localSelection : addressedSelection.value;
  const setSelection = addressedSelection === undefined ? setLocalSelection : addressedSelection.onChange;
  const [pickedIds, setPickedIds] = useState<ReadonlyArray<string>>([]);
  const [dismissedPick, setDismissedPick] = useState('');
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [editedLink, setEditedLink] = useState<EditedSupportToPrimaryLink | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DependencyGraphEdge | null>(null);
  const [managed, setManaged] = useState<{ kind: AssetPageKind, id: string, name: string } | null>(null);
  const pages = useAssetPages();
  const actionContext = useGraphActionContext({
    surface: grammar === 'access_relations' ? 'access-relations' : 'dependencies',
    organizationId: scenarioLayer?.organizationId,
    currentId: currentAssetId,
  });
  const { reading, set: setReading } = useGraphReading(keepsStateAs ?? instanceKey, readingDefaults ?? NEUTRAL_READING);
  const [declared, setDeclared] = useState<DeclaredDependency | null>(null);
  const [holdPlacesSignal, setHoldPlacesSignal] = useState(0);
  /** A dependency just declared, until the graph draws it or is found not to. */
  const [awaited, setAwaited] = useState<DrawnDependency | null>(null);
  const [fadedTypes, setFadedTypes] = useState<ReadonlySet<NodeTypeKey>>(new Set());
  const [fadedLinkKinds, setFadedLinkKinds] = useState<ReadonlySet<string>>(new Set());
  const [groupedTypes, setGroupedTypes] = useState<ReadonlySet<NodeTypeKey>>(new Set());
  const [hiddenTypes, setHiddenTypes] = useState<ReadonlySet<NodeTypeKey>>(new Set());
  /** The facet values the reader unchecked, as `type|facet|value`. */
  const [fadedFacets, setFadedFacets] = useState<ReadonlySet<string>>(new Set());
  /** The nodes the graph is centred on: the legend's gestures spare them. */
  const [centreIds, setCentreIds] = useState<ReadonlyArray<string>>([]);

  const deleteSupportToPrimaryLinks = useMutation(trpc.assetDependencies.deleteSupportToPrimaryLinks.mutationOptions({
    meta: { successMessage: msg`Dependency deleted successfully.` },
  }));
  const deleteSupportToSupportLinks = useMutation(trpc.assetDependencies.deleteSupportToSupportLinks.mutationOptions({
    meta: { successMessage: msg`Dependency deleted successfully.` },
  }));
  const deletePrimaryToPrimaryLinks = useMutation(trpc.assetDependencies.deletePrimaryToPrimaryLinks.mutationOptions({
    meta: { successMessage: msg`Dependency deleted successfully.` },
  }));

  // The overlay covers the page, so the key that leaves every other overlay has to leave this one.
  // A dialog opened over it takes the key first and marks it handled, which leaves full screen alone.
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

  const graphAreaRef = useRef<HTMLDivElement>(null);
  const [graphHeight, setGraphHeight] = useState(GRAPH_HEIGHT);
  const isLoaded = model !== null;
  // Measured rather than summed, since the depth notice comes and goes. The
  // resize this causes measures again, to the same value, so it settles.
  useEffect(() => {
    const area = graphAreaRef.current;
    const card = area?.parentElement;
    if (!isLoaded || isFullScreen || area === null || card === null || card === undefined) {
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
  }, [isLoaded, isFullScreen]);

  const pickKey = pickedIds.join('\n');
  const previewId = pickedIds.length > 1 && dismissedPick === pickKey
    ? null
    : previewedNodeId(pickedIds, ownSelection?.kind === 'node' ? ownSelection.id : null);
  const selection: DependencyGraphSelection | null = pickedIds.length > 1 ? (previewId === null ? null : { kind: 'node', id: previewId }) : ownSelection;
  const selectedId = selection?.kind === 'node' ? selection.id : null;
  const isEmpty = model !== null && (drawsUnlinkedNodes === true ? model.nodes.length === 0 : model.links.length === 0);
  const edges = model === null ? [] : drawnEdges(model);
  const selectedEdge = selection?.kind === 'edge' ? edges.find((edge) => edge.id === selection.id) : undefined;
  const exposedAssetCount = model?.links.filter((link) => link.kind === INTERNET_EXPOSURE_LINK).length ?? 0;

  // eslint-disable-next-line no-restricted-syntax -- the graph hands the drawn model to a simulation that owns its node objects.
  const shaped = useMemo(
    () => (model === null ? model : groupTypes(model, groupedTypes, new Set(centreIds))),
    [model, groupedTypes, centreIds],
  );
  const centres = new Set(centreIds);
  const exemptIds = [...centreIds, ...(currentAssetId === undefined ? [] : [currentAssetId])];
  const expansion = useFoldExpansion({ model: shaped, foldsByType: foldsByType !== false, exemptIds, depth, onDepthChange, history });
  const { drawn } = expansion;
  const shownSelected = isEmpty ? null : ((drawn ?? model)?.nodes.find((node) => node.id === selectedId) ?? null);
  const selectedNode = shownSelected?.type === GROUP_NODE && !isFoldGroupId(shownSelected.id) ? null : shownSelected;
  /** What falls if the selected supporting asset stops: the assets depending on it, which a group counts its own among. */
  const fallenIds = selectedNode?.type === SUPPORTING_ASSET_TYPE && shaped !== null
    ? new Set([...focusOnNode(shaped, selectedNode.id).nodeDirections].filter(([, side]) => side === 'dependent').map(([id]) => id))
    : undefined;
  const toggleGrouped = (key: NodeTypeKey): void => {
    const next = new Set(groupedTypes);
    if (!next.delete(key)) {
      next.add(key);
    }
    setGroupedTypes(next);
  };
  const toggleHidden = (key: NodeTypeKey): void => {
    const next = new Set(hiddenTypes);
    if (!next.delete(key)) {
      next.add(key);
    }
    setHiddenTypes(next);
  };
  /** A type group the legend folded unfolds whole; a group the graph folds draws its next page. */
  const expandGroupAt = (groupId: string): void => {
    const groupNode = drawn?.nodes.find((node) => node.id === groupId);
    const groupedType = groupNode === undefined ? null : nodeTypeKey(groupNode);
    if (isTypeGroupId(groupId) && groupedType !== null) {
      toggleGrouped(groupedType);
    } else {
      expansion.expandPage(groupId);
    }
  };
  const scenarioRows = scenarioLayer?.scenarios;
  const scenarioRequirements = scenarioLayer?.requirements;
  // eslint-disable-next-line no-restricted-syntax -- the graph hands the drawn model to a simulation that owns its node objects.
  const withScenarios = useMemo(
    () => addScenarioLayer(drawn ?? model, scenarioRows, scenarioRequirements),
    [drawn, model, scenarioRows, scenarioRequirements],
  );
  const preview: SelectionPreviewProps | undefined = pickedIds.length > 1 && previewId !== null
    ? {
      options: pickedIds.map((id) => ({ id, label: withScenarios?.nodes.find((node) => node.id === id)?.label ?? '' })),
      value: previewId,
      onChange: (id) => setSelection({ kind: 'node', id }),
    }
    : undefined;
  const selectedScenarioNode = withScenarios?.nodes.find((node) => node.id === selectedId && node.scenario !== undefined);
  const selectedRequirementNode = withScenarios?.nodes.find((node) => node.id === selectedId && node.requirement !== undefined);
  const filteredIds = drawn === null || kept === undefined || kept === null || kept === model ? undefined : fadedIdsOf(drawn, kept);
  const typeFadedIds = withScenarios === null ? new Set<string>() : fadedTypeIds(withScenarios, fadedTypes, centres);
  const legendHiddenIds = withScenarios === null ? new Set<string>() : hiddenTypeIds(withScenarios, hiddenTypes, centres);
  const fadedBeforeScenarios = typeFadedIds.size === 0 ? filteredIds : new Set([...(filteredIds ?? []), ...typeFadedIds]);
  const scenarioFadedIds = fadedScenarioIds(withScenarios, fadedBeforeScenarios);
  const linkFadedIds = withScenarios === null ? new Set<string>() : fadedLinkKindIds(withScenarios, fadedLinkKinds);
  const facetFadedIds = withScenarios === null ? new Set<string>() : fadedFacetIds(withScenarios, fadedFacets, centres);
  const fadedIds = scenarioFadedIds.size === 0 && linkFadedIds.size === 0 && facetFadedIds.size === 0
    ? fadedBeforeScenarios
    : new Set([...(fadedBeforeScenarios ?? []), ...scenarioFadedIds, ...linkFadedIds, ...facetFadedIds]);
  const selectEdge = (id: string): void => setSelection({ kind: 'edge', id });
  const followFocus = (scope: FocusScope | null, dropped?: boolean): void => {
    setCentreIds(scope?.centreIds ?? []);
    if (keepsViewInAddress) {
      focusHops?.onFocusChange?.(scope, dropped);
    }
  };

  const labelOf = (id: string): string => withScenarios?.nodes.find((node) => node.id === id)?.label ?? '';
  const editLink = (link: DependencyGraphEdge): void => {
    if (link.roles !== null) {
      setEditedLink({
        id: link.id,
        roles: link.roles,
        supportingAssetName: labelOf(link.target),
        primaryAssetName: labelOf(link.source),
      });
    }
  };

  /** One entry per link, named after its two ends when a mutual dependency holds two. */
  const linkActions = (edge: DrawnEdge): Array<ColumnGraphNodeAction> => edge.links.filter(isDeletableLink).map((link) => {
    const from = labelOf(link.target);
    const to = labelOf(link.source);
    return {
      id: `delete-${link.id}`,
      label: edge.links.length > 1 ? t`Delete the link: ${from} supports ${to}` : t`Delete this link`,
      icon: <Trash2 className="size-4" />,
      onSelect: () => setPendingDelete(link),
    };
  });

  const declareDrawn = (fromId: string, toId: string): void => {
    const shown = drawn ?? model;
    const plan = shown === null ? null : planDrawnDependency(shown, fromId, toId);
    if (plan !== null && 'dependency' in plan) {
      setDeclared({ dependency: plan.dependency, names: new Map([[fromId, labelOf(fromId)], [toId, labelOf(toId)]]) });
    } else if (plan !== null && plan.refusal === 'already_declared') {
      toast({ description: t`This dependency was already declared.`, variant: 'info' });
    }
  };

  /**
   * The graph draws the chain of the page's asset, not every link between the assets it shows, so a
   * dependency declared off that chain is saved and never drawn here. An unchanged refresh keeps the
   * model as it was, so only a wait tells it from a refresh still on its way.
   */
  const shownModel = drawn ?? model;
  if (awaited !== null && shownModel !== null && isDependencyDrawn(shownModel, awaited)) {
    setAwaited(null);
  }
  useEffect(() => {
    if (awaited === null) {
      return undefined;
    }
    const timer = setTimeout(() => {
      toast({ description: t`The dependency is declared, but this graph does not draw it: it is not on this asset's chain.`, variant: 'info' });
      setAwaited(null);
    }, OFF_CHAIN_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [awaited]);

  const confirmDelete = (): void => {
    const link = pendingDelete;
    setPendingDelete(null);
    if (link === null) {
      return;
    }
    if (link.kind === 'primary_dependency') {
      deletePrimaryToPrimaryLinks.mutate([link.id]);
    } else if (link.roles === null) {
      deleteSupportToSupportLinks.mutate([link.id]);
    } else {
      deleteSupportToPrimaryLinks.mutate([link.id]);
    }
    setSelection(null);
  };
  const assetCount = (kept ?? model)?.nodes.filter((node) => node.type === SUPPORTING_ASSET_TYPE).length ?? 0;
  const hiddenCount = model?.hiddenAssetCount ?? 0;
  const totalAssetCount = assetCount + hiddenCount;
  const shownCount = formatNumber(assetCount);
  const reachedCount = formatNumber(totalAssetCount);
  const canExpand = depth < DEPENDENCY_GRAPH_MAX_DEPTH;
  // An asset holding more providers than the graph draws keeps them folded at any depth.
  const foldsByWidth = model?.nodes.some((node) => node.type === AGGREGATE_NODE && node.foldedBy === 'width') ?? false;

  /** The page's own actions on a node, after those its entity type registers. */
  const nodeActions = (node: DependencyGraphNode): Array<ColumnGraphNodeAction> => {
    if (node.type === GROUP_NODE) {
      if (isTypeGroupId(node.id)) {
        return [{ id: 'expand-group', label: t`Unfold this group`, icon: <ChevronsUpDown className="size-4" />, onSelect: () => expandGroupAt(node.id) }];
      }
      const size = nextPageSize(node.hiddenProviderCount);
      return [
        { id: 'expand-page', label: t`Draw the next ${size}`, icon: <ChevronsUpDown className="size-4" />, onSelect: () => expandGroupAt(node.id) },
        { id: 'search-group', label: t`Find an asset in this group…`, icon: <TextSearch className="size-4" />, onSelect: () => setSelection({ kind: 'node', id: node.id }) },
      ];
    }
    if (node.type === AGGREGATE_NODE) {
      const deeper = {
        id: 'deeper',
        label: t`Show one level deeper`,
        icon: <UnfoldHorizontal className="size-4" />,
        onSelect: () => expansion.deepen(Math.min(depth + 1, DEPENDENCY_GRAPH_MAX_DEPTH)),
      };
      if (node.foldedBy === 'width') {
        return [{ ...deeper, disabledReason: t`Too many to draw at any depth` }];
      }
      return [canExpand ? deeper : { ...deeper, disabledReason: t`The graph already shows every level` }];
    }
    if (node.type !== PRIMARY_ASSET_TYPE && node.type !== SUPPORTING_ASSET_TYPE) {
      return [];
    }
    const kind: AssetPageKind = node.type === PRIMARY_ASSET_TYPE ? 'primary' : 'supporting';
    const regroupId = expansion.groupOfAsset(node.id)?.id;
    const hidden = expansion.hiddenCounts.get(node.id) ?? 0;
    return [
      {
        id: 'expand',
        label: t`Choose what to expand…`,
        icon: <UnfoldVertical className="size-4" />,
        onSelect: () => expansion.openExpand(node.id),
        disabledReason: hidden === 0 ? t`Every neighbour is drawn` : undefined,
      },
      {
        id: 'blast-radius',
        label: t`Show what falls if it fails (blast radius)`,
        icon: <Zap className="size-4" />,
        onSelect: () => (blastRadius === undefined ? pages.showBlastRadius(kind, node.id) : blastRadius.show([node.id], 'all')),
      },
      {
        id: 'manage',
        label: t`Manage its dependencies`,
        icon: <Link2 className="size-4" />,
        onSelect: () => setManaged({ kind, id: node.id, name: node.label }),
      },
      ...(regroupId === undefined ? [] : [{
        id: 'regroup',
        label: t`Group these assets again`,
        icon: <ChevronsDownUp className="size-4" />,
        onSelect: () => expansion.regroup(regroupId),
      }]),
    ];
  };

  const failableIds = new Set((drawn ?? model)?.nodes.filter(canDrawDependencyAt).map((node) => node.id));
  const failSelection = (nodeIds: ReadonlyArray<string>): Array<ColumnGraphNodeAction> => {
    const picked = pickedPrimaryAssets(nodeIds, failableIds, Number.POSITIVE_INFINITY);
    const block = failSelectionBlock(picked.length);
    return [{
      id: 'fail-selection',
      label: t`Make them fail`,
      icon: <Unplug className="size-4" />,
      onSelect: () => blastRadius?.show(picked, 'all'),
      disabledReason: block === 'none' ? t`Select an asset first` : (block === 'too-many' ? t`Select at most five assets` : undefined),
    }];
  };
  const failFocus = (nodeIds: ReadonlyArray<string>, hops: FocusHops): void => {
    const picked = pickedPrimaryAssets(nodeIds, failableIds, MAX_FAILING_ASSETS);
    if (picked.length > 0) {
      blastRadius?.show(picked, hops);
    }
  };

  const linkDrawing: ColumnGraphLinkDrawing<DependencyGraphNode> | undefined = declaresDependencies !== true || grammar === 'access_relations'
    ? undefined
    : {
      canStartAt: canDrawDependencyAt,
      canEndAt: (_from, to) => canDrawDependencyAt(to),
      onDraw: declareDrawn,
      editLabel: t`Draw dependencies`,
      editHint: t`Drag from an asset to what it depends on`,
    };
  /** The two assets picked, the first depending on the second, which the form can swap. */
  const declareActions = (nodeIds: ReadonlyArray<string>): Array<ColumnGraphNodeAction> => {
    if (linkDrawing === undefined) {
      return [];
    }
    const ends = nodeIds.map((id) => withScenarios?.nodes.find((node) => node.id === id));
    const [from, to] = ends;
    const declares = ends.length === 2 && from !== undefined && to !== undefined && canDrawDependencyAt(from) && canDrawDependencyAt(to);
    return [{
      id: 'declare-dependency',
      label: t`Declare a dependency`,
      icon: <Link2 className="size-4" />,
      toolbarGroup: 'create',
      onSelect: () => {
        if (declares) {
          declareDrawn(from.id, to.id);
        }
      },
      ...(declares ? {} : { disabledReason: t`Select exactly two assets` }),
    }];
  };
  const selectionActions = (nodeIds: ReadonlyArray<string>): Array<ColumnGraphNodeAction> => [
    ...declareActions(nodeIds),
    ...(blastRadius === undefined ? [] : failSelection(nodeIds)),
  ];

  const captionTag = grammar === 'access_relations'
    ? (node: DependencyGraphNode): DependencyGraphCaptionTag | null => {
      if (node.asset === null) {
        return null;
      }
      const { criticality, criticalityLift } = node.asset;
      return {
        label: getAssetCriticalityLabel(criticality),
        color: { property: criticalityRingProperty(criticality), fallback: '#7a7c85' },
        ...(criticalityLift === undefined || criticalityLift === null ? {} : { glyph: GLYPHS[LIFT_GLYPH] }),
      };
    }
    : undefined;

  const toggleIn = (current: ReadonlySet<string>, key: string): Set<string> => {
    const next = new Set(current);
    if (!next.delete(key)) {
      next.add(key);
    }
    return next;
  };
  const toggleFaded = (key: NodeTypeKey): void => setFadedTypes(toggleIn(fadedTypes, key));
  const toggleLinkKind = (id: string): void => setFadedLinkKinds(toggleIn(fadedLinkKinds, id));

  const shownGraph = withScenarios ?? model;
  const entityNodes = shownGraph === null ? [] : shownGraph.nodes.filter((node) => !isTechnicalNode(node.type));
  const entityTypes = new Set([
    ...entityNodes.map((node) => node.type),
    ...(shownGraph?.nodes ?? []).flatMap((node) => (node.memberType === undefined ? [] : [node.memberType])),
  ]);
  const linkTypes = new Set(shownGraph?.links.map((link) => link.kind) ?? []);
  const sizeScales = offeredSizeScales(entityTypes);
  const colorScales = offeredColorScales(linkTypes);
  const readingAction = readingToolbarAction(colorScales, sizeScales, reading, setReading);
  const types = shownGraph === null ? [] : legendTypes(shownGraph, centres);
  const linkKinds = shownGraph === null ? [] : linkKindCounts(shownGraph);

  const legendBadges = new Map<string, LegendBadge>();
  for (const node of entityNodes) {
    for (const badge of badgesOfNode({ id: node.id, type: node.type, data: node.data })) {
      const provider = badge.key.split(':')[0] ?? badge.key;
      const known = legendBadges.get(provider);
      if (known === undefined) {
        legendBadges.set(provider, {
          key: provider,
          label: badge.legendLabel ?? badge.label,
          icon: badge.icon,
          color: cssGraphColor(badgeColor(badge), effectiveTheme),
          pill: badge.value !== undefined,
          nodeIds: [node.id],
        });
      } else if (known.nodeIds.at(-1) !== node.id) {
        known.nodeIds.push(node.id);
      }
    }
  }

  const legend = model === null || isEmpty
    ? undefined
    : dependencyGraphLegend({
      types,
      fadedTypes,
      onToggleFaded: toggleFaded,
      groupedTypes,
      onToggleGrouped: toggleGrouped,
      hiddenTypes,
      onToggleHidden: toggleHidden,
      badges: [...legendBadges.values()],
      readingSections: readingLegendSections(
        offeredRings(entityTypes),
        colorScales.find((scale) => scale.id === reading.linkColor),
        sizeScales.find((scale) => scale.id === reading.nodeSize),
        effectiveTheme,
      ),
      linkKinds,
      hasMutualLink: edges.some(isMutualEdge),
      hasMarkedAsset: marksCurrentAsset === true && currentAssetId !== undefined,
    });

  /** The legend's type filter, a section per attribute the types drawn declare, and the kinds of link. */
  const facetSections: Array<ColumnGraphFilterSection> = [...entityTypes].flatMap((typeKey) => {
    const type = graphEntityType(typeKey);
    const bearers = entityNodes.filter((node) => node.type === typeKey);
    return (type?.facets ?? []).map((facet): ColumnGraphFilterSection => {
      const typeLabel = type?.label() ?? '';
      const facetLabel = facet.label();
      const options = facet.options().map((option) => ({
        id: option.value,
        label: option.label,
        count: bearers.filter((node) => facet.valueOf(node.data) === option.value).length,
      })).filter((option) => option.count > 0);
      return {
        kind: 'multi',
        id: `facet:${typeKey}:${facet.id}`,
        title: t`${typeLabel}: ${facetLabel}`,
        options,
        checked: options.filter((option) => !fadedFacets.has(`${typeKey}|${facet.id}|${option.id}`)).map((option) => option.id),
        onToggle: (value) => setFadedFacets(toggleIn(fadedFacets, `${typeKey}|${facet.id}|${value}`)),
      };
    }).filter((section) => section.options.length > 1);
  });
  const ownFilterSections: Array<ColumnGraphFilterSection> = model === null || isEmpty
    ? []
    : [
      {
        kind: 'multi',
        id: 'types',
        title: t`Types`,
        options: types.map((type) => ({
          id: type.key,
          label: type.look === null ? t`Not inventoried` : type.label,
          count: type.count,
          ...(type.look === null ? {} : { swatch: <GraphEntitySwatch look={type.look} size="xs" /> }),
        })),
        checked: types.filter((type) => !fadedTypes.has(type.key)).map((type) => type.key),
        onToggle: toggleFaded,
      },
      ...facetSections,
      {
        kind: 'multi',
        id: 'link-kinds',
        title: t`Links`,
        options: linkKinds.map(({ key, count }) => ({ id: linkKindKeyId(key), label: legendLinkLabel(key), count })),
        checked: linkKinds.map(({ key }) => linkKindKeyId(key)).filter((id) => !fadedLinkKinds.has(id)),
        onToggle: toggleLinkKind,
      },
    ];
  const allFilters: ColumnGraphFilters = {
    sections: [...ownFilterSections, ...(filters?.sections ?? [])],
    onClear: () => {
      setFadedTypes(new Set());
      setFadedFacets(new Set());
      setFadedLinkKinds(new Set());
      filters?.onClear();
    },
    alsoActive: filters?.alsoActive,
  };

  const highlights = drawn === null || grammar === 'access_relations' ? null : dependencyHighlights(drawn);
  const readings = highlights === null
    ? undefined
    : [
      { id: 'critical', label: t`Critical assets`, nodeIds: highlights.critical.map((asset) => asset.id) },
      { id: 'exposed', label: t`Exposed assets`, nodeIds: highlights.exposed.map((asset) => asset.id) },
      { id: 'unowned', label: t`Unowned assets`, nodeIds: highlights.unowned.map((asset) => asset.id) },
    ].filter((entry) => entry.nodeIds.length > 0);
  const toolbarActions: Array<ToolbarAction> = foldsByType === false
    ? []
    : [{
      id: 'regroup-all',
      group: 'arrange',
      priority: 0,
      label: t`Group the assets again`,
      icon: <ChevronsDownUp className="size-4" aria-hidden />,
      disabledReason: expansion.canRegroup ? undefined : t`No group is expanded`,
      onSelect: expansion.regroupAll,
    }];

  const drawnModel = isEmpty || model === null ? EMPTY_MODEL : (withScenarios ?? model);
  const graphCard = model === null ? <DependencyGraphPlaceholder isFullScreen={isFullScreen} height={graphHeight} grammar={grammar ?? 'dependencies'} /> : (
    <>
      <div ref={graphAreaRef} className="@container relative flex min-h-0 flex-1 flex-col">
        <DependencyGraph
          model={drawnModel}
          selection={selection}
          onSelect={setSelection}
          onPick={setPickedIds}
          onExpand={() => expansion.deepen(Math.min(depth + 1, DEPENDENCY_GRAPH_MAX_DEPTH))}
          onExpandGroup={expandGroupAt}
          hiddenCounts={expansion.hiddenCounts}
          onExpandNode={expansion.openExpand}
          nodeHint={expansion.nodeHint}
          layout={layout}
          canExpand={canExpand}
          fitSignal={fitSignal}
          arrangement={arrangement}
          instanceKey={instanceKey}
          isFullScreen={isFullScreen}
          onToggleFullScreen={() => {
            setIsFullScreen((current) => !current);
            setFitSignal((signal) => signal + 1);
          }}
          height={isFullScreen ? undefined : graphHeight + (extraHeight ?? 0)}
          markedNodeId={marksCurrentAsset === true ? currentAssetId : undefined}
          grammar={grammar}
          actionContext={actionContext}
          nodeActions={nodeActions}
          extraSelectionActions={selectionActions}
          onFocusBlastRadius={blastRadius === undefined ? undefined : failFocus}
          focusHops={{ ...focusHops, centres: keepsViewInAddress ? focusHops?.centres : undefined, onFocusChange: followFocus }}
          focusOn={focusOn}
          keepsStateAs={keepsStateAs}
          status={{ emptyState, failure: loadedModel === null ? failure : undefined, refreshing: isRefreshing }}
          linkActions={declaresDependencies === true ? linkActions : undefined}
          groupedNodes={model.nodes}
          fallenIds={fallenIds}
          fadedIds={fadedIds}
          linkDrawing={linkDrawing}
          holdPlacesSignal={holdPlacesSignal}
          readings={readings}
          reading={reading}
          captionTag={captionTag}
          toolbar={{
            ...toolbar,
            legend: legend === undefined ? undefined : { ...legend, hiddenIds: legendHiddenIds, onShowHidden: () => setHiddenTypes(new Set()) },
            filters: allFilters.sections.length === 0 ? undefined : allFilters,
            actions: [...(toolbar?.actions ?? []), ...toolbarActions, ...(readingAction === null ? [] : [readingAction])],
          }}
          imageCaption={() => dependencyGraphImageCaption(withScenarios ?? model, grammar ?? 'dependencies', currentAssetId, fadedIds)}
        />
        {selectedNode?.type === GROUP_NODE && (
          <DependencyGroupPanel
            node={selectedNode}
            allNodes={model.nodes}
            fallenIds={fallenIds}
            onExpandPage={() => expansion.expandPage(selectedNode.id)}
            onPick={(assetId) => expansion.pickMember(selectedNode.id, assetId)}
            onClose={() => setSelection(null)}
          />
        )}
        {selectedNode?.type === PRIMARY_ASSET_TYPE && (
          <PrimaryAssetPanel
            assetId={selectedNode.id}
            drawnLinkIds={new Set((drawn ?? model).links.filter((link) => link.kind === 'primary_dependency').map((link) => link.id))}
            preview={preview}
            onSelectNode={(id) => {
              if ((drawn ?? model).nodes.some((node) => node.id === id)) {
                setSelection({ kind: 'node', id });
              }
            }}
            onClose={() => {
              setSelection(null);
              setDismissedPick(pickKey);
            }}
          />
        )}
        {selectedNode !== null && selectedNode.type !== GROUP_NODE && selectedNode.type !== PRIMARY_ASSET_TYPE && (
          <DependencyGraphPanel
            node={selectedNode}
            opensItsPage={selectedNode.id !== currentAssetId}
            model={drawn ?? model}
            exposedAssetCount={exposedAssetCount}
            edges={edges}
            onSelectEdge={selectEdge}
            onEditLink={editLink}
            onClose={() => {
              setSelection(null);
              setDismissedPick(pickKey);
            }}
            impactExplanation={impactExplanations?.asset}
            grammar={grammar}
            preview={preview}
            actionContext={actionContext}
          />
        )}
        {selectedScenarioNode?.scenario !== undefined && scenarioLayer !== undefined && withScenarios !== null && (
          <ScenarioPanel
            key={selectedScenarioNode.id}
            scenario={selectedScenarioNode.scenario}
            linked={{
              assets: withScenarios.links
                .filter((link) => link.kind === 'scenario_target' && link.target === selectedScenarioNode.id)
                .map((link) => ({ id: link.source, name: labelOf(link.source) })),
              requirements: withScenarios.links
                .filter((link) => link.kind === 'scenario_break' && link.target === selectedScenarioNode.id)
                .map((link) => ({ id: link.source, name: labelOf(link.source) })),
            }}
            organizationId={scenarioLayer.organizationId}
            onSelectNode={(id) => setSelection({ kind: 'node', id })}
            preview={preview}
            onClose={() => {
              setSelection(null);
              setDismissedPick(pickKey);
            }}
          />
        )}
        {selectedRequirementNode?.requirement !== undefined && scenarioLayer !== undefined && (
          <RequirementPanel
            key={selectedRequirementNode.id}
            requirement={selectedRequirementNode.requirement}
            organizationId={scenarioLayer.organizationId}
            preview={preview}
            onClose={() => {
              setSelection(null);
              setDismissedPick(pickKey);
            }}
          />
        )}
        {selectedEdge !== undefined && (
          <DependencyGraphLinkCard
            edge={selectedEdge}
            model={model}
            onClose={() => setSelection(null)}
            onEdit={editLink}
            onDelete={setPendingDelete}
            deletesPrimaryLinks={declaresDependencies === true}
            shareExplanation={impactExplanations?.link}
          />
        )}
      </div>
      {hiddenCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 px-4 py-2" style={{ borderTop: SUBTLE_BORDER }}>
          <Text as="span" variant="content-compact" className="text-default-secondary">
            {foldsByWidth
              ? <Trans>{shownCount} of {reachedCount} assets shown, too many to draw them all.</Trans>
              : <Trans>{shownCount} of {reachedCount} assets shown, the depth cuts the rest.</Trans>}
          </Text>
          {canExpand && !foldsByWidth && (
            <Button priority="secondary" onClick={() => expansion.deepen(DEPENDENCY_GRAPH_MAX_DEPTH)}>
              <Trans>See the whole chain</Trans>
            </Button>
          )}
        </div>
      )}
    </>
  );

  return (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      <GraphHistoryContext value={history}>{graphCard}</GraphHistoryContext>
      <ExpandFoldedDialog
        target={expansion.target}
        onExpand={expansion.expand}
        onDeepen={canExpand ? () => expansion.deepen(Math.min(depth + 1, DEPENDENCY_GRAPH_MAX_DEPTH)) : undefined}
        onClose={expansion.closeExpand}
      />
      <SupportToPrimaryLinkEditSheet link={editedLink} onClose={() => setEditedLink(null)} />
      {managed?.kind === 'supporting' && (
        <ManageSupportingAssetDependenciesDrawer
          open
          onClose={() => setManaged(null)}
          supportingAssetId={managed.id}
          supportingAssetName={managed.name}
        />
      )}
      {managed?.kind === 'primary' && (
        <ManagePrimaryAssetDependenciesDrawer
          open
          onClose={() => setManaged(null)}
          primaryAssetId={managed.id}
          primaryAssetName={managed.name}
        />
      )}
      <DeclareDependencyDrawer
        declared={declared}
        onClose={() => setDeclared(null)}
        onDeclared={(dependency) => {
          setHoldPlacesSignal((signal) => signal + 1);
          setAwaited(dependency);
        }}
      />
      <DeleteConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null);
          }
        }}
        onConfirm={confirmDelete}
        title={<Trans>Delete dependency</Trans>}
        description={<Trans>Are you sure you want to delete this dependency? This action cannot be undone.</Trans>}
      />
    </Paper>
  );
};
