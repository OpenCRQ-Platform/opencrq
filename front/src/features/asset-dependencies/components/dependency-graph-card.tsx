import { Button, Paper, Spinner, Text, Icon, Skeleton, SkeletonGroup } from '@filigran/design-system';
import { Skeleton, toast } from '@filigran/ui';
import { msg, plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import type { DependencyGraphView } from '../graph-view-options';
import type { AssetCategory, AssetRelationKind, PrimaryToPrimaryLinkStrength } from '@app/module/client';
import {
  ASSET_CRITICALITY_VALUES,
  DEPENDENCY_GRAPH_MAX_DEPTH,
  POSTURE_BANDS,
  postureSeverityBand,
  PRIMARY_TO_PRIMARY_LINK_STRENGTHS,
  SEVERITY_BANDS,
  UNKNOWN_LINK_ROLE,
} from '@app/module/client';
import { ArrowUpRight, FoldVertical, Link2, Radar, Trash2, Undo2, UnfoldHorizontal, UnfoldVertical } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { ColumnGraphArrangement, ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { AssetDomain, DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode, DependencyGraphSelection, DrawnEdge, GraphDirection, GraphGrammar } from '../dependency-graph-utils';
import type { AssetPageKind } from '../hooks/use-asset-pages';
import type { NodeTypeKey } from '../dependency-graph-legend-utils';
import type { EditedSupportToPrimaryLink } from './support-to-primary-link-edit-sheet';
import type { FoldGrouping } from './use-fold-expansion';
import type { DeclaredDependency } from './declare-dependency-drawer';
import type { DrawnDependency } from '../drawn-dependency-utils';
import { DeleteConfirmDialog } from '../../../components/shared/delete-confirm-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../components/ui/select';
import { useTRPC } from '../../../lib';
import { severityBandFillColor, severityBandLabel } from '../../finding-score';
import { postureBandLabel } from '../../supporting-assets/components/posture-band-word';
import { assetRelationLegendLabel } from '../../supporting-assets/asset-relation-labels';
import { getAssetCriticalityLabel } from '../../../utils';
import { formatNumber } from '../../../utils/format-number';
import {
  assetDomainColor,
  criticalityRingProperty,
  drawnEdges,
  fadedIdsOf,
  groupTallColumns,
  isDeletableLink,
  isMutualEdge,
  isStoredLinkKind,
  presentDomains,
  PRIMARY_LINK_COLOR_PROPERTY,
  PRIMARY_LINK_STRENGTH_ALPHA,
  UNKNOWN_STRENGTH_COLOR_PROPERTY,
} from '../dependency-graph-utils';
import {
  fadedTypeIds,
  groupTypes,
  isTypeGroupId,
  keepSharedAssets,
  legendTypes,
  linkKindCounts,
  sharedAssetCount,
} from '../dependency-graph-legend-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { LINK_INK, MARKED_HALO_INK, TINT_ALPHA } from '../../../components/shared/column-graph-paint';
import { useTheme } from '../../../providers/theme-provider';
import { TooltipHint, TooltipHintProvider } from '../../../components/shared/tooltip-hint';
import { useAssetPages } from '../hooks/use-asset-pages';
import { isDependencyDrawn, planDrawnDependency } from '../drawn-dependency-utils';
import { DeclareDependencyDrawer } from './declare-dependency-drawer';
import { GapIcon } from '../../../components/ui/gap-icon';
import { DependencyGraph } from './dependency-graph';
import { DependencyGraphCounters } from './dependency-graph-counters';
import { assetDomainLabel, dependencyGraphImageCaption } from './dependency-graph-image-caption';
import { DependencyGraphLegendPanel } from './dependency-graph-legend-panel';
import { DependencyGraphLinkCard } from './dependency-graph-link-card';
import { DependencyGraphPanel } from './dependency-graph-panel';
import { ManagePrimaryAssetDependenciesDrawer, ManageSupportingAssetDependenciesDrawer } from './manage-dependencies-drawer';
import { SupportToPrimaryLinkEditSheet } from './support-to-primary-link-edit-sheet';
import { useFoldExpansion } from './use-fold-expansion';
import { ExpandFoldedDialog } from './expand-folded-dialog';

/** The least the graph is given: the card grows to end with the first screen. */
const GRAPH_HEIGHT = 460;
/** Past the doorbell's delivery and a refetch of the graph, a declared link it still lacks is off its chain. */
const OFF_CHAIN_NOTICE_MS = 6000;
const PAGE_BOTTOM_GAP = 24;
/** Every depth, since an aggregate node raises it one level at a time and the select has to show it. */
const DEPTH_OPTIONS = Array.from({ length: DEPENDENCY_GRAPH_MAX_DEPTH }, (_, index) => index + 1);
const FINDING_PILL_BANDS = ['critical', 'high'] as const;
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const SUBTLE_BORDER = '1px solid var(--fds-border-elevation-subtle-soft)';
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const CURRENT_ASSET_HALO_SHADOW = `0 0 0 2px var(--fds-bg-elevation-default-layer-1), 0 0 0 4px ${MARKED_HALO_INK}`;

interface DependencyGraphDepthSelectProps {
  depth: number,
  onDepthChange: (depth: number) => void,
}

interface DependencyGraphCardProps extends DependencyGraphDepthSelectProps {
  /** `null` while the graph loads: a failed query is the caller's to render, or it spins for ever. */
  model: DependencyGraphModel | null,
  /**
   * The part of `model` the filters keep, counted and said in words: the rest stays drawn, faded, so
   * nothing moves when a filter changes. All of it by default.
   */
  kept?: DependencyGraphModel | null,
  /** Shown when the model holds no link, or no node at all with `drawsUnlinkedNodes`. */
  emptyState: ReactNode,
  /** Draws the nodes of a model that holds no link yet, rather than the empty state. */
  drawsUnlinkedNodes?: boolean,
  /** The asset whose page holds the graph. */
  currentAssetId?: string,
  /** Haloes that asset and names the halo in the legend, for a graph it does not root. */
  marksCurrentAsset?: boolean,
  hidesCounters?: boolean,
  /** The "i" of an asset's impact and of a link's share of the attack, on the Targets graph alone. */
  impactExplanations?: {
    asset: (assetId: string) => ReactNode,
    link: (link: DependencyGraphEdge) => ReactNode,
  },
  /** The access relations draw each asset's criticality band, which the dependencies leave to the panel. */
  grammar?: GraphGrammar,
  /** Folds the tall columns into groups around this anchor, but for the groups and assets `expanded` holds. */
  grouping?: FoldGrouping,
  layout?: 'free' | 'layered',
  arrangement?: ColumnGraphArrangement,
  /** Where the reader can write dependencies: a link drawn from an asset to another declares one. */
  declaresDependencies?: boolean,
  toolbar?: ColumnGraphToolbarSlots<DependencyGraphView>,
}

interface DependencyGraphLegendProps {
  domains: Array<AssetDomain>,
  hasImpact: boolean,
  hasUndeclaredLink: boolean,
  hasMutualLink: boolean,
  hasMarkedAsset: boolean,
  hasPrimaryLink: boolean,
  /** Null on the dependency graph, whose links all read "supports". */
  relationKinds: Array<AssetRelationKind> | null,
  hasLift: boolean,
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

const GRAPH_DIRECTIONS: Array<GraphDirection> = ['both', 'providers', 'dependents'];

const graphDirectionLabel = (direction: GraphDirection): string => {
  switch (direction) {
    case 'both': return t({ message: 'Both', context: 'graph direction' });
    case 'providers': return t({ message: 'Depends on', context: 'graph direction' });
    case 'dependents': return t({ message: 'Dependents', context: 'graph direction' });
  }
};

interface DependencyGraphDirectionSelectProps {
  direction: GraphDirection,
  onDirectionChange: (direction: GraphDirection) => void,
}

export const DependencyGraphDirectionSelect: FunctionComponent<DependencyGraphDirectionSelectProps> = ({ direction, onDirectionChange }) => (
  <Select value={direction} onValueChange={(value) => onDirectionChange(GRAPH_DIRECTIONS.find((candidate) => candidate === value) ?? 'both')}>
    <SelectTrigger className="w-[180px]" aria-label={t`Graph direction`}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      {GRAPH_DIRECTIONS.map((option) => (
        <SelectItem key={option} value={option}>
          {graphDirectionLabel(option)}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

const LegendCluster: FunctionComponent<{ title: string, children: ReactNode }> = ({ title, children }) => (
  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-content-caption text-default-secondary">
    <span className="text-default-primary">{title}</span>
    {children}
  </span>
);

const LegendRule: FunctionComponent<{ color: string, dashed?: boolean }> = ({ color, dashed }) => (
  <span
    aria-hidden
    className={`h-0 w-4 border-t-2 ${dashed === true ? 'border-dashed' : ''}`}
    style={{ borderColor: color }}
  />
);

const StrengthSample: FunctionComponent<{ strength: PrimaryToPrimaryLinkStrength }> = ({ strength }) => (
  <svg aria-hidden width="16" height="4" viewBox="0 0 16 4">
    <line
      x1="0"
      y1="2"
      x2="16"
      y2="2"
      strokeWidth="3"
      strokeDasharray={strength === 'unknown' ? '5 4' : undefined}
      opacity={PRIMARY_LINK_STRENGTH_ALPHA[strength]}
      style={{ stroke: `var(${strength === 'unknown' ? UNKNOWN_STRENGTH_COLOR_PROPERTY : PRIMARY_LINK_COLOR_PROPERTY})` }}
    />
  </svg>
);

const DependencyGraphLegend: FunctionComponent<DependencyGraphLegendProps> = ({
  domains,
  hasImpact,
  hasUndeclaredLink,
  hasMutualLink,
  hasMarkedAsset,
  hasPrimaryLink,
  relationKinds,
  hasLift,
}) => {
  const { effectiveTheme } = useTheme();
  const tintPercent = TINT_ALPHA[effectiveTheme] * 100;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2" style={{ borderTop: SUBTLE_BORDER }}>
      {domains.length > 0 && (
        <LegendCluster title={t`Domains`}>
          {domains.map((domain) => (
            <span key={domain} className="flex items-center gap-2">
              <span
                aria-hidden
                className="size-3 rounded-full border-2"
                style={{ borderColor: assetDomainColor(domain), backgroundColor: `color-mix(in srgb, ${assetDomainColor(domain)} ${tintPercent}%, transparent)` }}
              />
              {assetDomainLabel(domain)}
            </span>
          ))}
        </LegendCluster>
      )}

      {relationKinds !== null && (
        <LegendCluster title={t`Criticality`}>
          {[...ASSET_CRITICALITY_VALUES].reverse().map((band) => (
            <span key={band} className="flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: `var(${criticalityRingProperty(band)})` }} />
              {getAssetCriticalityLabel(band)}
            </span>
          ))}
          {hasLift && (
            <span className="flex items-center gap-1.5">
              <Icon name="arrow-up" size={16} className="text-default-primary" />
              <Trans>given by the assigned user</Trans>
            </span>
          )}
        </LegendCluster>
      )}

      {hasImpact && (
        <LegendCluster title={t`Impact if compromised`}>
          {SEVERITY_BANDS.map((band) => (
            <span key={band} className="flex items-center gap-1.5">
              <span className="inline-flex" style={{ color: severityBandFillColor(band) }}><GapIcon name="crown" size={16} /></span>
              {severityBandLabel(band)}
            </span>
          ))}
        </LegendCluster>
      )}

      <LegendCluster title={t`OpenCRQ Posture`}>
        {POSTURE_BANDS.map((band) => (
          <span key={band} className="flex items-center gap-1.5">
            <span className="inline-flex" style={{ color: severityBandFillColor(postureSeverityBand(band)) }}><Icon name="shield" size={16} /></span>
            {postureBandLabel(band)}
          </span>
        ))}
      </LegendCluster>

      <span className="flex items-center gap-1.5 text-content-caption text-default-secondary">
        <GapIcon name="rss" size={16} className="text-[color:var(--fds-icon-default)]" />
        <Trans>Internet-facing</Trans>
      </span>

      <LegendCluster title={t`Findings`}>
        {FINDING_PILL_BANDS.map((band) => (
          <span key={band} className="flex items-center gap-1.5">
            <Text
              as="span"
              variant="content-caption"
              aria-hidden
              className="inline-flex h-3.5 min-w-4 items-center justify-center rounded-full px-1 font-bold text-[color:var(--fds-text-negative-primary)]"
              style={{ backgroundColor: severityBandFillColor(band) }}
            >
              {band === 'critical' ? 1 : 3}
            </Text>
            {severityBandLabel(band)}
          </span>
        ))}
      </LegendCluster>

      <LegendCluster title={t`Links`}>
        {relationKinds === null ? (
          <span className="flex items-center gap-2">
            <span className="inline-flex" style={{ color: LINK_INK }}><GapIcon name="move-right" size={16} /></span>
            <Trans>supports</Trans>
          </span>
        ) : relationKinds.map((kind) => (
          <span key={kind} className="flex items-center gap-2">
            <span className="inline-flex" style={{ color: LINK_INK }}><GapIcon name="move-right" size={16} /></span>
            {assetRelationLegendLabel(kind)}
          </span>
        ))}
        {hasMutualLink && (
          <span className="flex items-center gap-2">
            <Icon name="arrow-right-left" size={16} />
            <Trans>support each other</Trans>
          </span>
        )}
        {hasUndeclaredLink && (
          <span className="flex items-center gap-2">
            <LegendRule color="var(--fds-text-default-secondary)" dashed />
            <Trans>not declared</Trans>
          </span>
        )}
      </LegendCluster>

      {hasPrimaryLink && (
        <LegendCluster title={t`Between primary assets`}>
          {PRIMARY_TO_PRIMARY_LINK_STRENGTHS.map((strength) => (
            <span key={strength} className="flex items-center gap-1.5">
              <StrengthSample strength={strength} />
              {getLinkStrengthLabel(strength)}
            </span>
          ))}
        </LegendCluster>
      )}

      {hasMarkedAsset && (
        <span className="flex items-center gap-2 text-content-caption text-default-secondary">
          <span
            aria-hidden
            className="mx-1 size-2.5 rounded-full border-2"
            style={{ borderColor: `var(${criticalityRingProperty('unknown')})`, boxShadow: CURRENT_ASSET_HALO_SHADOW }}
          />
          <Trans>this asset</Trans>
        </span>
      )}

      <span className="ml-auto text-content-caption text-default-secondary">
        <Trans>Ctrl or Cmd and the wheel zoom the graph</Trans>
      </span>
    </div>
  );
};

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
  model,
  kept,
  depth,
  onDepthChange,
  emptyState,
  drawsUnlinkedNodes,
  currentAssetId,
  marksCurrentAsset,
  hidesCounters,
  impactExplanations,
  grammar,
  grouping,
  layout,
  arrangement,
  declaresDependencies,
  toolbar,
}) => {
  const trpc = useTRPC();
  const [selection, setSelection] = useState<DependencyGraphSelection | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [editedLink, setEditedLink] = useState<EditedSupportToPrimaryLink | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DependencyGraphEdge | null>(null);
  const [managed, setManaged] = useState<{ kind: AssetPageKind, id: string, name: string } | null>(null);
  const pages = useAssetPages();
  const [declared, setDeclared] = useState<DeclaredDependency | null>(null);
  const [holdPlacesSignal, setHoldPlacesSignal] = useState(0);
  /** A dependency just declared, until the graph draws it or is found not to. */
  const [awaited, setAwaited] = useState<DrawnDependency | null>(null);
  const [fadedTypes, setFadedTypes] = useState<ReadonlySet<NodeTypeKey>>(new Set());
  const [groupedCategories, setGroupedCategories] = useState<ReadonlySet<AssetCategory>>(new Set());
  const [sharedOnly, setSharedOnly] = useState(false);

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
  // Measured rather than summed, since the counters wrap and the depth notice comes and goes. The
  // resize this causes measures again, to the same value, so it settles.
  useEffect(() => {
    const area = graphAreaRef.current;
    const card = area?.parentElement;
    if (!isLoaded || isFullScreen || area === null || card === null || card === undefined) {
      return;
    }
    const fit = (): void => {
      const areaBox = area.getBoundingClientRect();
      const below = card.getBoundingClientRect().bottom - areaBox.bottom;
      const top = areaBox.top + window.scrollY;
      setGraphHeight(Math.max(GRAPH_HEIGHT, Math.floor(window.innerHeight - top - below - PAGE_BOTTOM_GAP)));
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

  const selectedId = selection?.kind === 'node' ? selection.id : null;
  const selectedNode = model?.nodes.find((node) => node.id === selectedId) ?? null;
  const edges = model === null ? [] : drawnEdges(model);
  const selectedEdge = selection?.kind === 'edge' ? edges.find((edge) => edge.id === selection.id) : undefined;
  const exposedAssetCount = model?.links.filter((link) => link.kind === 'internet_exposure').length ?? 0;
  const hasUnknownRole = model?.links.some((link) => link.roles?.includes(UNKNOWN_LINK_ROLE) === true) ?? false;

  // eslint-disable-next-line no-restricted-syntax -- the graph hands the drawn model to a simulation that owns its node objects.
  const shaped = useMemo(
    () => (model === null ? model : groupTypes(sharedOnly ? keepSharedAssets(model) : model, groupedCategories)),
    [model, sharedOnly, groupedCategories],
  );
  const expansion = useFoldExpansion({ model: shaped, grouping, depth, onDepthChange });
  const { drawn } = expansion;
  const toggleGrouped = (categoryId: AssetCategory): void => {
    const next = new Set(groupedCategories);
    if (!next.delete(categoryId)) {
      next.add(categoryId);
    }
    setGroupedCategories(next);
  };
  /** A type group the legend folded unfolds whole; any other opens the choice of what to draw. */
  const expandGroupAt = (groupId: string): void => {
    const group = drawn?.nodes.find((node) => node.id === groupId)?.group;
    if (isTypeGroupId(groupId) && group?.by === 'type') {
      toggleGrouped(group.categoryId);
    } else {
      expansion.openExpand(groupId);
    }
  };
  const filteredIds = drawn === null || kept === undefined || kept === null || kept === model ? undefined : fadedIdsOf(drawn, kept);
  const typeFadedIds = drawn === null ? new Set<string>() : fadedTypeIds(drawn, fadedTypes);
  const fadedIds = typeFadedIds.size === 0 ? filteredIds : new Set([...(filteredIds ?? []), ...typeFadedIds]);
  const selectNode = (id: string | null): void => {
    const folding = id === null ? undefined : drawn?.nodes.find((node) => node.groupMemberIds?.includes(id) === true);
    if (folding !== undefined) {
      if (isTypeGroupId(folding.id)) {
        expandGroupAt(folding.id);
      } else {
        expansion.expandGroup(folding.id);
      }
    }
    setSelection(id === null ? null : { kind: 'node', id });
  };
  const hasFolds = expansion.canUndo || (drawn?.nodes.some((node) => node.kind === 'group' || (node.kind === 'aggregate' && node.foldedBy !== 'width')) ?? false);
  const selectEdge = (id: string): void => setSelection({ kind: 'edge', id });

  const labelOf = (id: string): string => model?.nodes.find((node) => node.id === id)?.label ?? '';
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
  const assetCount = (kept ?? model)?.nodes.filter((node) => node.kind === 'asset').length ?? 0;
  const hiddenCount = model?.hiddenAssetCount ?? 0;
  const totalAssetCount = assetCount + hiddenCount;
  const shownCount = formatNumber(assetCount);
  const reachedCount = formatNumber(totalAssetCount);
  const canExpand = depth < DEPENDENCY_GRAPH_MAX_DEPTH;
  // An asset holding more providers than the graph draws keeps them folded at any depth.
  const foldsByWidth = model?.nodes.some((node) => node.kind === 'aggregate' && node.foldedBy === 'width') ?? false;
  const isEmpty = model !== null && (drawsUnlinkedNodes === true ? model.nodes.length === 0 : model.links.length === 0);

  /** The group an expanded asset was folded in, which folds it back. */
  const expandedGroupOf = (nodeId: string): string | undefined => {
    if (model === null || grouping === undefined || grouping.expanded.size === 0) {
      return undefined;
    }
    return groupTallColumns(model, grouping.anchorId, grouping.byRole, new Set()).nodes
      .find((node) => grouping.expanded.has(node.id) && node.groupMemberIds?.includes(nodeId) === true)?.id;
  };

  const nodeActions = (node: DependencyGraphNode): Array<ColumnGraphNodeAction> => {
    if (node.kind === 'group') {
      return grouping === undefined && !isTypeGroupId(node.id) ? [] : [{
        id: 'expand-group',
        label: t`Choose what to expand…`,
        icon: <UnfoldVertical className="size-4" />,
        onSelect: () => expandGroupAt(node.id),
      }];
    }
    if (node.kind === 'aggregate') {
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
    if (node.kind === 'internet') {
      return [];
    }
    const kind: AssetPageKind = node.kind === 'primary' ? 'primary' : 'supporting';
    const regroupId = expandedGroupOf(node.id);
    const drawnOutOfItsGroup = grouping?.expanded.has(node.id) === true;
    const isCurrent = node.id === currentAssetId;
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
        label: t`Centre the blast radius here`,
        icon: <Radar className="size-4" />,
        onSelect: () => pages.showBlastRadius(kind, node.id),
      },
      {
        id: 'open',
        label: t`Open the asset`,
        icon: <ArrowUpRight className="size-4" />,
        onSelect: () => pages.openAsset(kind, node.id),
        disabledReason: isCurrent ? t`This page is the asset's own` : undefined,
      },
      {
        id: 'manage',
        label: t`Manage its dependencies`,
        icon: <Link2 className="size-4" />,
        onSelect: () => setManaged({ kind, id: node.id, name: node.label }),
      },
      ...((regroupId === undefined && !drawnOutOfItsGroup) || grouping === undefined ? [] : [{
        id: 'regroup',
        label: t`Group these assets again`,
        icon: <FoldVertical className="size-4" />,
        onSelect: () => grouping.onExpandedChange(new Set([...grouping.expanded].filter((id) => id !== regroupId && id !== node.id))),
      }]),
    ];
  };

  const relationKinds = model === null || grammar !== 'access_relations'
    ? null
    : [...new Set(model.links.flatMap((link) => (isStoredLinkKind(link.kind) && link.kind !== 'depends_on' ? [link.kind] : [])))];

  const graphCard = model === null ? <DependencyGraphPlaceholder isFullScreen={isFullScreen} height={graphHeight} grammar={grammar ?? 'dependencies'} /> : (
    <>
      {hidesCounters !== true && (
        <DependencyGraphCounters
          model={kept ?? model}
          assetCount={assetCount}
          selectedId={selectedId}
          onSelect={selectNode}
          countsAlone={grammar === 'access_relations'}
        />
      )}
      <div ref={graphAreaRef} className="relative flex min-h-0 flex-1 flex-col">
        <DependencyGraph
          model={drawn ?? model}
          selection={selection}
          onSelect={setSelection}
          onExpand={() => expansion.deepen(Math.min(depth + 1, DEPENDENCY_GRAPH_MAX_DEPTH))}
          onExpandGroup={expandGroupAt}
          hiddenCounts={expansion.hiddenCounts}
          onExpandNode={expansion.openExpand}
          nodeHint={expansion.nodeHint}
          layout={layout}
          canExpand={canExpand}
          fitSignal={fitSignal}
          arrangement={arrangement}
          isFullScreen={isFullScreen}
          onToggleFullScreen={() => {
            setIsFullScreen((current) => !current);
            setFitSignal((signal) => signal + 1);
          }}
          height={isFullScreen ? undefined : graphHeight}
          markedNodeId={marksCurrentAsset === true ? currentAssetId : undefined}
          grammar={grammar}
          nodeActions={nodeActions}
          linkActions={declaresDependencies === true ? linkActions : undefined}
          groupedNodes={model.nodes}
          fadedIds={fadedIds}
          onDrawDependency={declaresDependencies === true ? declareDrawn : undefined}
          holdPlacesSignal={holdPlacesSignal}
          toolbar={toolbar}
          imageCaption={() => dependencyGraphImageCaption(drawn ?? model, grammar ?? 'dependencies', currentAssetId, fadedIds)}
        />
        {hasFolds && (
          <div className="absolute right-3 top-3">
            <TooltipHintProvider>
              <TooltipHint hint={expansion.canUndo ? t`Folds again what the last expansion drew` : t`No expansion to undo yet`}>
                <span tabIndex={expansion.canUndo ? undefined : 0}>
                  <Button
                    priority="secondary"
                    size="sm"
                    startIcon={<Undo2 className="size-3.5" aria-hidden />}
                    disabled={!expansion.canUndo}
                    onClick={expansion.undo}
                  >
                    <Trans>Undo the last expansion</Trans>
                  </Button>
                </span>
              </TooltipHint>
            </TooltipHintProvider>
          </div>
        )}
        <DependencyGraphLegendPanel
          isPanelOpen={selectedNode !== null || selectedEdge !== undefined}
          types={legendTypes(drawn ?? model)}
          fadedTypes={fadedTypes}
          onToggleFaded={(key) => {
            const next = new Set(fadedTypes);
            if (!next.delete(key)) {
              next.add(key);
            }
            setFadedTypes(next);
          }}
          groupedCategories={groupedCategories}
          onToggleGrouped={toggleGrouped}
          linkKinds={linkKindCounts(drawn ?? model)}
          sharedOnly={grammar === 'access_relations' ? undefined : { checked: sharedOnly, count: sharedAssetCount(model), onChange: setSharedOnly }}
        />
        {selectedNode !== null && (
          <DependencyGraphPanel
            node={selectedNode}
            opensItsPage={selectedNode.id !== currentAssetId}
            model={model}
            exposedAssetCount={exposedAssetCount}
            edges={edges}
            onSelectEdge={selectEdge}
            onEditLink={editLink}
            onClose={() => setSelection(null)}
            impactExplanation={impactExplanations?.asset}
            grammar={grammar}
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
      <DependencyGraphLegend
        domains={presentDomains(model)}
        hasImpact={model.nodes.some((node) => node.impact !== undefined)}
        hasUndeclaredLink={exposedAssetCount > 0 || hasUnknownRole}
        hasMutualLink={edges.some(isMutualEdge)}
        hasMarkedAsset={marksCurrentAsset === true && currentAssetId !== undefined}
        hasPrimaryLink={model.links.some((link) => link.kind === 'primary_dependency')}
        relationKinds={relationKinds}
        hasLift={model.nodes.some((node) => node.asset?.criticalityLift !== undefined && node.asset.criticalityLift !== null)}
      />
    </>
  );

  return (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      {isEmpty ? (
        <div className="flex flex-col items-center justify-center gap-4 p-10" style={{ minHeight: GRAPH_HEIGHT }}>
          {emptyState}
        </div>
      ) : graphCard}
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
