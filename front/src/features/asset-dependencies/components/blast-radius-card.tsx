import { Icon, Paper, Spinner, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { GraphEntityNode } from '../../../components/shared/graph-entity-types';
import type { GraphReading } from '../../../components/shared/graph-reading';
import type { SupportingAssetEntity } from '../asset-entity-types';
import type { ToolbarAction } from '../../../components/shared/column-graph-toolbar';
import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel, SupportToPrimaryLinkRole } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { BlastRadiusHit, FailingAsset } from '../blast-radius-utils';
import type { FailingOption } from '../blast-scenario-utils';
import type { RequirementAtStake } from '../primary-asset-graph-utils';
import type { ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { ColumnGraphLegendContent } from '../../../components/shared/column-graph-legend';
import type { BlastRadiusNode, DrawnSource, RequirementEnd } from './blast-radius-graph';
import { ColumnGraphNotice } from '../../../components/shared/column-graph-notice';
import { NODE_RADIUS, readCanvasColor } from '../../../components/shared/column-graph-paint';
import { radialSpacing } from '../../../components/shared/radial-layout-utils';
import { measureFitHeight } from '../../../components/shared/graph-fit-height';
import { useTRPC } from '../../../lib';
import { formatList } from '../../../utils/format-list';
import { useBlastThreshold } from '../blast-radius-threshold';
import { useGraphSelection } from '../use-graph-view';
import { DEFAULT_BLAST_THRESHOLD } from '../blast-radius-threshold-utils';
import { blastWalk, combinedBlastRadius, compareFallen, failingReachedByAnother, failSelectionBlock, hitsWithin, loopReturn, MAX_FAILING_ASSETS, pickedPrimaryAssets, radialLayout, requirementSlotId, requirementSlots, strengthTally } from '../blast-radius-utils';
import { failingWith, failingWithout, resolveFailingSources } from '../blast-scenario-utils';
import { requirementsAtStakeThrough } from '../downstream-impact-utils';
import { getLinkRoleLabel } from '../link-role-labels';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { requirementsAtStake } from '../primary-asset-graph-utils';
import { useGraphArrangement } from '../use-graph-arrangement';
import { usePrimaryAssetChainState } from '../use-primary-asset-chain';
import { RequirementPanel } from '../../requirements/components/requirement-panel';
import { useGraphReading } from '../../../components/shared/graph-reading';
import { offeredColorScales, offeredRings, offeredSizeScales, readingLegendSections, readingToolbarAction } from '../../../components/shared/graph-reading-controls';
import { useGraphActionContext } from '../../../components/shared/use-graph-action-context';
import { useTheme } from '../../../providers/theme-provider';
import { PRIMARY_ASSET_TYPE, SUPPORTING_ASSET_TYPE } from '../asset-entity-types';
import { REQUIREMENT_TYPE } from '../../requirements/requirement-entity-type';
import { GapIcon } from '../../../components/ui/gap-icon';
import { blastRadiusImageCaption, blastRadiusSummary } from './blast-radius-image-caption';
import { BlastRadiusGraph, sourceRoom } from './blast-radius-graph';
import { BlastScenarioLine } from './blast-scenario-line';
import { FailingAssetPicker } from './failing-asset-picker';
import { overallLevelColorProperty } from './primary-asset-graph';
import { strengthFilter } from './graph-filter-sections';
import { BrokenTag, PrimaryAssetPanel } from './primary-asset-graph-panels';
import { SupportingAssetOpenPanel } from './supporting-asset-open-panel';
import { BlastLinkPanel } from './blast-radius-link-panel';
import { GraphPanelPlacementContext } from './graph-panel-placement';

/** What falls is read along the strength of the links an outage travels. */
const BLAST_READING: GraphReading = { linkColor: 'strength', nodeSize: null, nodeWeight: null };
const BLAST_LINK_TYPES = ['primary_dependency'];

const GRAPH_HEIGHT = 460;
const PAGE_BOTTOM_GAP = 24;
/** What the card keeps under the area measured: the toolbar's row and the gap of its border. */
const TOOLBAR_ROOM = 44;
const SPACING = radialSpacing(NODE_RADIUS);
/** The layout's root when several assets fail: a point the failing assets sit around, which no node stands on. */
const SEVERAL_FAILING_ROOT = 'failing-assets';
/** One hue per failing asset, so the dots of what each reaches tell them apart, which is why `MAX_FAILING_ASSETS` is as many. */
const SOURCE_COLOR_PROPERTIES = [
  '--fds-color-feedback-error-primary',
  '--fds-color-filigran-ia-primary',
  '--fds-color-feedback-info-primary',
  '--fds-color-feedback-warning-primary',
  '--fds-color-filigran-tonic-primary',
] as const;
const SUPPORTING_ASSET_OPTIONS_LIMIT = 500;
// eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy
const SUBTLE_BORDER = '1px solid var(--fds-border-elevation-subtle-soft)';

interface BlastRadiusCardProps {
  organizationId: string,
  /** The assets failing, primary or supporting, in the order they were added: the one set the scenario is about. */
  failingIds: ReadonlyArray<string>,
  onFailingIdsChange: (ids: Array<string>) => void,
  onLeave: () => void,
  /** Names the graph the scenario was opened from, in the button giving it back: no such button when left out. */
  previousViewLabel?: string,
  /** The links from a failing asset the scenario counts, as the focus it was reached from set them: every link when left out. */
  reach?: FocusHops,
  /** The supporting asset a page is about, whose name the supporting assets read below may not hold. */
  supportingPageAsset?: { id: string, name: string },
  /** `false` for a card sharing its page with others: its selection and its threshold stay in the card. */
  keepsViewInAddress?: boolean,
  /** Pixels added to the height the graph fits the screen with, for a card the reader dragged taller. */
  extraHeight?: number,
  /**
   * Names this card among the others of its page, so that its display choices, its view and its
   * hidden nodes are its own: required where the page holds several graphs.
   */
  instanceKey?: string,
}

interface FallenGroup {
  key: string,
  title: string,
  hits: Array<BlastRadiusHit>,
}

/**
 * Answers "if these assets stop, what falls with them, how far and how surely", on a radial drawing
 * around the failing assets, the scenario said in a line over the canvas.
 */
export const BlastRadiusCard: FunctionComponent<BlastRadiusCardProps> = ({
  organizationId,
  failingIds,
  onFailingIdsChange,
  onLeave,
  previousViewLabel,
  reach: givenReach,
  supportingPageAsset,
  keepsViewInAddress: givenKeepsViewInAddress,
  extraHeight,
  instanceKey,
}) => {
  const keepsViewInAddress = givenKeepsViewInAddress ?? true;
  const reach = givenReach ?? 'all';
  const trpc = useTRPC();
  const { chain, failed: chainFailed, retry: retryChain } = usePrimaryAssetChainState(organizationId);
  const arrangement = useGraphArrangement('blast-radius', failingIds[0] ?? organizationId);
  const { effectiveTheme } = useTheme();
  const actionContext = useGraphActionContext({ surface: 'blast-radius', organizationId });
  const { reading, set: setReading } = useGraphReading(instanceKey === undefined ? 'blast-radius' : `${instanceKey}:blast-radius`, BLAST_READING);
  const { shown, setShown, resetShown } = useBlastThreshold({ inAddress: keepsViewInAddress });
  const { selection, setSelection } = useGraphSelection({ inAddress: keepsViewInAddress });
  const selectedId = selection?.kind === 'node' ? selection.id : null;
  const selectedLinkId = selection?.kind === 'edge' ? selection.id : null;
  const setSelectedId = (id: string | null): void => setSelection(id === null ? null : { kind: 'node', id });
  const selectLink = (id: string | null): void => setSelection(id === null ? null : { kind: 'edge', id });
  const [pointedId, setPointedId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const failingKey = failingIds.join('|');
  const [framedFor, setFramedFor] = useState(failingKey);
  if (framedFor !== failingKey) {
    setFramedFor(failingKey);
    setFitSignal((signal) => signal + 1);
  }
  const areaRef = useRef<HTMLDivElement>(null);
  /** `null` until the area is measured: the graph is mounted at its height, or its first frame would be made for another one. */
  const [measuredHeight, setGraphHeight] = useState<number | null>(null);
  const graphHeight = measuredHeight ?? GRAPH_HEIGHT;
  const isLoaded = chain !== null;

  const { data: supportingAssets } = useQuery(trpc.supportingAssets.listSupportingAssets.queryOptions({
    organizationId,
    limit: SUPPORTING_ASSET_OPTIONS_LIMIT,
    sortBy: 'mapped',
    membershipOrganizationId: organizationId,
  }));
  const primaryNames = new Map((chain?.assets ?? []).map((asset) => [asset.id, asset.name]));
  const supportingNames = new Map((supportingAssets?.items ?? []).map((asset) => [asset.id, asset.name ?? asset.derivedName ?? '']));
  const supportingRows = new Map((supportingAssets?.items ?? []).map((asset) => [asset.id, asset]));
  if (supportingPageAsset !== undefined && !supportingNames.has(supportingPageAsset.id)) {
    supportingNames.set(supportingPageAsset.id, supportingPageAsset.name);
  }
  const chosen = chain === null ? [] : resolveFailingSources(failingIds, primaryNames, supportingNames, supportingAssets !== undefined, MAX_FAILING_ASSETS);
  const supportingSources = chosen.filter((source) => source.kind === 'supporting');
  const supportingLinks = useQueries({
    queries: supportingSources.map((source) => trpc.assetDependencies.getSupportToPrimaryLinksBySupportingAssetId.queryOptions({ supportingAssetId: source.id })),
  });

  useEffect(() => {
    const area = areaRef.current;
    if (!isLoaded || isFullScreen || area === null) {
      return;
    }
    const fit = (): void => {
      setGraphHeight(measureFitHeight(area, TOOLBAR_ROOM, PAGE_BOTTOM_GAP, GRAPH_HEIGHT));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [isLoaded, isFullScreen]);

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

  if (chain === null && chainFailed) {
    return (
      <Paper className="relative" style={{ minHeight: GRAPH_HEIGHT }}>
        <ColumnGraphNotice
          kind="error"
          failure={{
            title: t`Failed to load the blast radius`,
            description: t`An error occurred while reading the primary assets and the dependencies between them. Please try again.`,
            onRetry: retryChain,
          }}
          onShowHidden={() => undefined}
        />
      </Paper>
    );
  }

  if (chain === null) {
    return (
      <Paper className="flex items-center justify-center p-10" style={{ minHeight: GRAPH_HEIGHT }}>
        <Spinner size="xl" />
      </Paper>
    );
  }

  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const levels = new Map<string, SecurityNeedLevel | null>(chain.model.nodes.map((node) => [node.id, node.overallLevel]));
  for (const source of chosen) {
    names.set(source.id, source.name);
  }
  const nameOf = (id: string): string => names.get(id) ?? '';

  const chosenIds = chosen.map((source) => source.id);
  const canAddSource = chosen.length < MAX_FAILING_ASSETS;
  const setFailing = (ids: Array<string>): void => {
    if (ids.length === 0) {
      onLeave();
    } else {
      onFailingIdsChange(ids);
    }
  };
  const options: Array<FailingOption> = [
    ...chain.assets.map((asset): FailingOption => ({ id: asset.id, name: asset.name, kind: 'primary', level: levels.get(asset.id) ?? null })),
    ...[...supportingNames].map(([id, name]): FailingOption => ({ id, name, kind: 'supporting', level: null })),
  ].filter((option) => option.name !== '');
  const picker = <FailingAssetPicker open={isPickerOpen} onOpenChange={setIsPickerOpen} options={options} failingIds={chosenIds} onFailingIdsChange={setFailing} />;

  if (chosen.length === 0) {
    return (
      <Paper className="flex flex-col gap-3 p-0">
        <BlastScenarioLine
          isOverCanvas={false}
          headline={t`No asset is failing`}
          details={[]}
          chips={[]}
          onRemove={() => undefined}
          onAdd={() => setIsPickerOpen(true)}
          onClearAll={onLeave}
          backLabel={previousViewLabel}
        />
        <p className="m-0 px-4 pb-4 text-default-secondary"><Trans>Add a failing asset to see what falls with it.</Trans></p>
        {picker}
      </Paper>
    );
  }

  const roles = new Map<string, ReadonlyArray<SupportToPrimaryLinkRole>>();
  const directOf = new Map<string, ReadonlyArray<string>>();
  supportingSources.forEach((source, index) => {
    const linksOfSource = (supportingLinks[index]?.data ?? []).filter((link) => link.organizationId === organizationId);
    directOf.set(source.id, linksOfSource.map((link) => link.primaryAssetId));
    linksOfSource.forEach((link) => roles.set(link.primaryAssetId, link.roles));
  });
  const failing: Array<FailingAsset> = chosen.map((source) => ({ id: source.id, directIds: directOf.get(source.id) }));
  const isMulti = chosen.length > 1;
  /** A failing supporting asset read from the scope's list, the one record of it this card holds. */
  const supportingEntity = (id: string, name: string): GraphEntityNode => {
    const row = supportingRows.get(id);
    const data: SupportingAssetEntity = {
      id,
      name: row?.name ?? name,
      derivedName: row?.derivedName ?? null,
      categoryId: row?.categoryId ?? 'generic_asset',
      criticality: row?.criticality ?? 'unknown',
      exposure: row?.exposure ?? 'unknown',
      ownerName: row?.owner?.name ?? null,
      firstSeenAt: row?.firstSeenAt ?? null,
      lastSeenAt: row?.lastSeenAt ?? null,
      postureScore: row?.posture ?? null,
      criticalFindingCount: 0,
      highFindingCount: 0,
      supportedPrimaryAssetCount: new Set(directOf.get(id) ?? []).size,
    };
    return { id, type: SUPPORTING_ASSET_TYPE, data };
  };
  const drawnSources: Array<DrawnSource> = chosen.map((source, index) => ({
    id: source.id,
    name: source.name,
    color: readCanvasColor(SOURCE_COLOR_PROPERTIES[index % SOURCE_COLOR_PROPERTIES.length], '#e51e10'),
    entity: source.kind === 'supporting'
      ? supportingEntity(source.id, source.name)
      : { id: source.id, type: PRIMARY_ASSET_TYPE, data: { id: source.id, name: source.name, overallLevel: levels.get(source.id) ?? null } },
  }));
  const sourceColorOf = (id: string): string => {
    const index = chosen.findIndex((source) => source.id === id);
    return `var(${SOURCE_COLOR_PROPERTIES[Math.max(0, index) % SOURCE_COLOR_PROPERTIES.length]})`;
  };

  const walks = new Map(failing.map((source) => [source.id, blastWalk(chain.links, source.id, source.directIds)]));
  const tally = strengthTally([...walks.values()].map((walk) => hitsWithin(walk, reach)), new Set(chosen.map((source) => source.id)));
  const reachedFailingCount = isMulti ? failingReachedByAnother(walks).length : 0;
  const wholeRadius = combinedBlastRadius(chain.links, failing, new Set(shown));
  const radius = { ...wholeRadius, hits: hitsWithin(wholeRadius.hits, reach) };
  const rootId = isMulti ? SEVERAL_FAILING_ROOT : chosen[0].id;
  const sourceSlots: Array<BlastRadiusHit> = isMulti
    ? chosen.map((source) => ({
      assetId: source.id, distance: 0, path: [rootId, source.id], weakest: null, loopPath: null,
      parentId: rootId, linkStrength: null, isContext: false, reachedBy: [source.id],
    }))
    : [];
  const falling = radius.hits.filter((hit) => !hit.isContext);
  const direct = falling.filter((hit) => hit.distance === 1).length;
  const directCount = falling.filter((hit) => hit.weakest === null).length;
  const hasLoop = radius.hits.some((hit) => hit.loopPath !== null);
  const whicheverCount = falling.filter((hit) => hit.reachedBy.length === chosen.length).length;
  const fallingIds = new Set(falling.map((hit) => hit.assetId));
  const atStakeById = new Map<string, RequirementAtStake & { parentId: string }>();
  for (const source of failing) {
    const entries = source.directIds === undefined ? requirementsAtStake(chain.model, source.id) : requirementsAtStakeThrough(chain.model, source.directIds);
    for (const entry of entries) {
      if ((entry.reach.kind === 'own' || fallingIds.has(entry.reach.assetId)) && !atStakeById.has(entry.node.id)) {
        atStakeById.set(entry.node.id, { ...entry, parentId: entry.reach.kind === 'own' ? source.id : entry.reach.assetId });
      }
    }
  }
  const atStake = [...atStakeById.values()];
  const assetSlots = [...sourceSlots, ...radius.hits];
  const layout = radialLayout(
    rootId,
    [...assetSlots, ...requirementSlots(atStake.map((entry) => ({ requirementId: entry.node.id, parentId: entry.parentId })), assetSlots)],
    names,
    SPACING.ringGap,
    SPACING.minArc,
    SPACING.maxRingGap,
    levels,
    new Map(chosen.map((source) => [source.id, sourceRoom(source.name, chosen.length > 1)])),
  );
  const requirementEnds: Array<RequirementEnd> = atStake.map((entry) => ({
    id: requirementSlotId(entry.node.id),
    requirementId: entry.node.id,
    name: entry.node.requirement.name,
    broken: entry.node.broken,
    criteria: entry.node.criteria,
    parentId: entry.parentId,
  }));
  const directLabel = (assetId: string): string => {
    const linkRoles = roles.get(assetId) ?? [];
    return linkRoles.length === 0 ? t`Direct` : formatList(linkRoles.map(getLinkRoleLabel));
  };
  const brokenCount = atStake.filter((entry) => entry.node.broken).length;
  const selected = radius.hits.find((hit) => hit.assetId === selectedId) ?? null;
  const selectedWeakest = selected?.weakest === null || selected === null ? null : getLinkStrengthLabel(selected.weakest);
  const linkStrength = (dependentId: string, providerId: string): string => {
    const found = chain.links.filter((link) => link.dependentAssetId === dependentId && link.providerAssetId === providerId);
    const [strongest] = PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((strength) => found.some((link) => link.strength === strength));
    return strongest === undefined ? '' : getLinkStrengthLabel(strongest);
  };
  const selectedLoop = selected === null || selected.loopPath === null
    ? null
    : selected.loopPath.slice(1).map((id, index) => {
      const name = nameOf(id);
      const strength = linkStrength(selected.loopPath?.[index] ?? '', id);
      return strength === '' ? name : `${name} (${strength})`;
    }).join(' → ');
  const selectedSources = selected === null ? '' : formatList(selected.reachedBy.map(nameOf));
  const selectedPartner = selected === null || selected.loopPath === null ? null : nameOf(loopReturn(selected.loopPath, new Set()).partnerId);

  const groups: Array<FallenGroup> = (() => {
    const order = compareFallen(names, levels);
    if (!isMulti) {
      return [...new Set(falling.map((hit) => hit.distance))].sort((a, b) => a - b).map((ring) => ({
        key: `ring:${ring}`,
        title: plural(ring, { one: '# link', other: '# links' }),
        hits: falling.filter((hit) => hit.distance === ring).sort(order),
      }));
    }
    const byKey = new Map<string, Array<BlastRadiusHit>>();
    for (const hit of falling) {
      const key = chosen.filter((source) => hit.reachedBy.includes(source.id)).map((source) => source.id).join('+');
      byKey.set(key, [...(byKey.get(key) ?? []), hit]);
    }
    const allKey = chosen.map((source) => source.id).join('+');
    return [...byKey].sort(([first], [second]) => (first === allKey ? -1 : second === allKey ? 1 : first.split('+').length - second.split('+').length))
      .map(([key, hits]) => {
        const who = formatList(key.split('+').map(nameOf));
        const title = key === allKey
          ? t`Falls whichever fails`
          : key.includes('+') ? t`Falls if one of ${who} fails` : t`Falls only if ${who} fails`;
        return { key, title, hits: hits.sort(order) };
      });
  })();

  const toggle = (strength: PrimaryToPrimaryLinkStrength): void => setShown(shown.includes(strength)
    ? shown.filter((candidate) => candidate !== strength)
    : PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((candidate) => candidate === strength || shown.includes(candidate)));

  const addFailing = (id: string): void => setFailing(failingWith(chosenIds, [id], MAX_FAILING_ASSETS));
  const allowedIds = new Set([...primaryNames.keys(), ...chosenIds]);

  const requirementOfSlot = new Map(atStake.map((entry) => [requirementSlotId(entry.node.id), entry.node.id]));
  const selectedRequirementId = selectedId === null ? undefined : requirementOfSlot.get(selectedId);
  const selectedSource = chosen.find((source) => source.id === selectedId);
  const blastExtra = selected === null
    ? undefined
    : (
      <div className="flex flex-col gap-1.5 px-3.5 py-3" style={{ borderTop: SUBTLE_BORDER }}>
        <Text as="span" variant="title-xs" className="text-default-primary"><Trans>In this blast radius</Trans></Text>
        <Text as="span" variant="content-compact" className="text-default-secondary">
          {plural(selected.distance, { one: '# link away', other: '# links away' })}
          {selected.distance > 1 && ` · ${selected.path.slice(1, -1).map(nameOf).join(' → ')}`}
        </Text>
        <Text as="span" variant="content-compact" className="text-default-secondary">
          {selectedWeakest === null ? directLabel(selected.assetId) : t`Weakest link: ${selectedWeakest}`}
        </Text>
        {isMulti && selected.reachedBy.length > 0 && (
          <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Falls if any of these fails: {selectedSources}</Trans></Text>
        )}
        {selectedLoop !== null && (
          <Text as="span" variant="content-compact" className="text-[color:var(--fds-color-feedback-warning-primary)]">
            <Trans>A loop: {selectedPartner} also needs it, through {selectedLoop}. It falls all the same, losing what it depends on.</Trans>
          </Text>
        )}
        {selectedLoop !== null && (
          <Text as="span" variant="content-compact" className="text-default-secondary">
            <Trans>These assets and a failing asset need each other: restoring one needs the other, so their restart has to be planned together.</Trans>
          </Text>
        )}
      </div>
    );
  const nodePanel = (() => {
    if (selectedId === null) {
      return null;
    }
    const onClose = (): void => setSelectedId(null);
    if (selectedRequirementId !== undefined) {
      const requirement = chain.requirements.find((row) => row.id === selectedRequirementId);
      return requirement === undefined
        ? null
        : (
          <RequirementPanel
            key={requirement.id}
            requirement={requirement}
            breakingScenarios={chain.brokenBy.get(requirement.id) ?? []}
            primaryAssets={chain.assets}
            organizationId={organizationId}
            onSelectPrimaryAsset={setSelectedId}
            onClose={onClose}
          />
        );
    }
    if (selectedSource?.kind === 'supporting') {
      return <SupportingAssetOpenPanel id={selectedSource.id} name={selectedSource.name} onClose={onClose} />;
    }
    return <PrimaryAssetPanel assetId={selectedId} organizationId={organizationId} extra={blastExtra} onSelectNode={setSelectedId} onClose={onClose} />;
  })();
  const linkPanel = selectedLinkId === null
    ? null
    : (
      <BlastLinkPanel
        linkId={selectedLinkId}
        hits={radius.hits}
        model={chain.model}
        requirementEnds={requirementEnds}
        rolesOf={(assetId) => roles.get(assetId) ?? []}
        nameOf={nameOf}
        onSelectNode={setSelectedId}
        onClose={() => selectLink(null)}
      />
    );
  const nodeActions = (node: BlastRadiusNode): Array<ColumnGraphNodeAction> => {
    if (requirementOfSlot.has(node.id)) {
      return [];
    }
    const source = chosen.find((candidate) => candidate.id === node.id);
    const showFallout: ColumnGraphNodeAction = {
      id: 'blast-radius',
      label: t`Show what falls if it fails (blast radius)`,
      icon: <Icon name="zap" size={16} />,
      onSelect: () => setFailing([node.id]),
      disabledReason: source !== undefined && chosen.length === 1 ? t`This blast radius is already shown` : undefined,
    };
    if (source === undefined) {
      return [
        showFallout,
        {
          id: 'fail-too',
          label: t`Make it fail too`,
          icon: <GapIcon name="unplug" size={16} />,
          onSelect: () => addFailing(node.id),
          disabledReason: canAddSource ? undefined : t`No more failing assets can be added`,
        },
      ];
    }
    return [
      showFallout,
      {
        id: 'stop-failing',
        label: t`Stop its failure`,
        icon: <Icon name="x" size={16} />,
        onSelect: () => setFailing(failingWithout(chosenIds, node.id)),
      },
    ];
  };

  const failSelection = (nodeIds: ReadonlyArray<string>): Array<ColumnGraphNodeAction> => {
    const picked = pickedPrimaryAssets(nodeIds, allowedIds, Number.POSITIVE_INFINITY);
    const block = failSelectionBlock(picked.length);
    return [{
      id: 'fail-selection',
      label: t`What falls if they fail`,
      icon: <Icon name="zap" size={16} />,
      onSelect: () => setFailing(picked),
      disabledReason: block === 'none' ? t`Select a primary asset first` : (block === 'too-many' ? t`Select at most five assets` : undefined),
    }];
  };
  const filters = {
    sections: [strengthFilter({ id: 'weakest-link', title: t`Weakest link`, countOf: (strength) => tally[strength], shown, defaults: DEFAULT_BLAST_THRESHOLD, onToggle: toggle })],
    onClear: resetShown,
  };
  const fallingCount = falling.length;
  const requirementCount = atStake.length;
  const hiddenCount = radius.hiddenCount;
  const chosenNames = formatList(chosen.map((source) => source.name));
  const drawnTypes = [PRIMARY_ASSET_TYPE, ...(chosen.some((source) => source.kind === 'supporting') ? [SUPPORTING_ASSET_TYPE] : []), ...(requirementEnds.length === 0 ? [] : [REQUIREMENT_TYPE])];
  const colorScales = offeredColorScales(BLAST_LINK_TYPES);
  const sizeScales = offeredSizeScales(drawnTypes);
  const readingAction = readingToolbarAction(colorScales, sizeScales, reading, setReading);
  const legend: ColumnGraphLegendContent = {
    sections: [
      {
        id: 'nodes',
        title: t`Nodes`,
        rows: [
          { id: 'rings', label: t`Rings: links away from the failing asset`, swatch: <Icon name="circle" size={16} className="size-3 text-default-secondary" /> },
          ...(isMulti
            ? [{
              id: 'dots',
              label: t`Dots: which failing assets reach it; a white outline: reached whichever fails`,
              swatch: <span aria-hidden className="size-2 rounded-full bg-[color:var(--fds-text-default-secondary)]" />,
            }]
            : []),
        ],
      },
      {
        id: 'links',
        title: t`Links`,
        rows: [
          ...(hasLoop
            ? [{
              id: 'loop',
              label: t`a loop: a failing asset, or an asset on its path, also needs it`,
              swatch: <Icon name="repeat" size={16} className="size-3 text-[color:var(--fds-color-feedback-warning-primary)]" />,
            }]
            : []),
        ],
      },
      ...readingLegendSections(
        offeredRings(drawnTypes),
        colorScales.find((scale) => scale.id === reading.linkColor),
        sizeScales.find((scale) => scale.id === reading.nodeSize),
        effectiveTheme,
      ),
    ],
  };

  const fallingText = plural(fallingCount, { one: '# asset falls', other: '# assets fall' });
  const failingText = plural(chosen.length, { one: '# asset failing', other: '# assets failing' });
  const thresholdText = shown.map(getLinkStrengthLabel).join(' + ');
  const sentence = (() => {
    if (shown.length === 0) {
      return t`${failingText}: ${fallingText}`;
    }
    return fallingCount === 0 ? t`${failingText}: no asset falls at ${thresholdText}` : t`${failingText}: ${fallingText} at ${thresholdText}`;
  })();
  const reachText = reach === 'all' ? '' : plural(reach, { one: '# link', other: '# links' });
  const headline = reach === 'all' ? sentence : t`${sentence}, within ${reachText}`;
  const requirementText = plural(requirementCount, { one: '# requirement at stake', other: '# requirements at stake' });
  const details = [
    ...(directCount > 0 ? [plural(directCount, { one: '# supported directly, always shown', other: '# supported directly, always shown' })] : []),
    ...(hiddenCount > 0 ? [plural(hiddenCount, { one: '# hidden by the threshold', other: '# hidden by the threshold' })] : []),
    ...(requirementCount > 0 ? [brokenCount > 0 ? `${requirementText} (${plural(brokenCount, { one: '# broken', other: '# broken' })})` : requirementText] : []),
  ];
  const notes = [
    ...(isMulti && whicheverCount > 0 ? [plural(whicheverCount, {
      one: '# of them would fall even if only one of the failing assets stopped.',
      other: '# of them would fall even if only one of the failing assets stopped.',
    })] : []),
    ...(reachedFailingCount > 0 ? [plural(reachedFailingCount, {
      one: '# failing asset is also reached by another one: it counts as failing, not as fallen.',
      other: '# failing assets are also reached by another one: they count as failing, not as fallen.',
    })] : []),
  ];
  const addAction: ToolbarAction = {
    id: 'add-failing',
    group: 'create',
    priority: 5,
    label: t`Add a failing asset`,
    icon: <Icon name="plus" size={16} />,
    onSelect: () => setIsPickerOpen(true),
  };

  return (
    <Paper className={`@container flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      {/* 1140 px is the widest column (340) beside the 800 px the canvas keeps: narrower, the list stacks below. */}
      <div className={`grid grid-cols-[minmax(0,1fr)] @[1140px]:grid-cols-[minmax(0,1fr)_minmax(260px,340px)] ${isFullScreen ? 'min-h-0 flex-1' : ''}`}>
        <div ref={areaRef} className="relative flex min-w-0 flex-col">
          <BlastScenarioLine
            isOverCanvas
            onResize={() => setFitSignal((signal) => signal + 1)}
            headline={headline}
            details={details}
            chips={chosen.map((source) => ({ id: source.id, name: source.name, color: sourceColorOf(source.id) }))}
            onRemove={(id) => setFailing(failingWithout(chosenIds, id))}
            onAdd={() => setIsPickerOpen(true)}
            onClearAll={onLeave}
            backLabel={previousViewLabel}
          />
          {(isFullScreen || measuredHeight !== null) && (
            <BlastRadiusGraph
              rootId={rootId}
              sources={drawnSources}
              hits={radius.hits}
              layout={layout}
              names={names}
              levels={levels}
              selectedId={selectedId}
              selectedLinkId={selectedLinkId}
              pointedId={pointedId}
              onSelect={setSelectedId}
              onSelectLink={selectLink}
              fitSignal={fitSignal}
              arrangement={arrangement}
              instanceKey={instanceKey}
              isFullScreen={isFullScreen}
              onToggleFullScreen={() => {
                setIsFullScreen((current) => !current);
                setFitSignal((signal) => signal + 1);
              }}
              height={isFullScreen ? undefined : graphHeight + (extraHeight ?? 0)}
              requirementEnds={requirementEnds}
              nodeActions={nodeActions}
              selectionActions={failSelection}
              toolbar={{ legend, filters, actions: [addAction, ...(readingAction === null ? [] : [readingAction])] }}
              reading={reading}
              actionContext={actionContext}
              imageCaption={() => blastRadiusImageCaption({
                sources: drawnSources,
                hits: radius.hits,
                levels,
                summary: blastRadiusSummary({ isMulti, names: isMulti ? chosenNames : chosen[0].name, fallingCount, directCount: direct, whicheverCount }),
                requirementCount,
                brokenCount,
                hiddenCount,
              })}
            />
          )}
        </div>
        {/* The borders are arbitrary properties: `fds.css` ships the plain border names unlayered, which would beat the container variants. */}
        <aside
          aria-label={t`What falls, ring by ring`}
          className="flex min-w-0 flex-col overflow-y-auto [border-top:1px_solid_var(--fds-border-elevation-subtle-soft)] @[1140px]:[border-top:0] @[1140px]:[border-left:1px_solid_var(--fds-border-elevation-subtle-soft)]"
          style={{ maxHeight: isFullScreen ? '100%' : graphHeight + (extraHeight ?? 0) }}
          onPointerLeave={() => setPointedId(null)}
        >
          <GraphPanelPlacementContext.Provider value="beside">
            {nodePanel}
            {linkPanel}
          </GraphPanelPlacementContext.Provider>
          {fallingCount === 0 && (
            <div className="flex flex-col gap-1 px-4 py-3" style={{ borderBottom: SUBTLE_BORDER }}>
              <span className="font-medium text-default-primary">{shown.length === 0 ? t`Nothing falls` : t`Nothing falls at ${thresholdText}`}</span>
              <Text as="span" variant="content-compact" className="text-default-secondary">
                <Trans>The Weakest link filter in the toolbar sets which links count: widen it to see more.</Trans>
              </Text>
            </div>
          )}
          {notes.length > 0 && (
            <div className="flex flex-col gap-1 px-4 py-3" style={{ borderBottom: SUBTLE_BORDER }}>
              {notes.map((note) => <Text as="span" key={note} variant="content-compact" className="text-default-secondary">{note}</Text>)}
            </div>
          )}
          {groups.map((group) => (
            <section key={group.key} className="flex flex-col">
              <Text as="h3" variant="content-compact" className="sticky top-0 m-0 bg-[var(--fds-bg-elevation-default-layer-1)] px-4 py-2 text-default-secondary uppercase">
                {group.title} · {group.hits.length}
              </Text>
              <ul className="m-0 flex list-none flex-col p-0">
                {group.hits.map((hit) => (
                  <li key={hit.assetId}>
                    <button
                      type="button"
                      aria-pressed={selectedId === hit.assetId}
                      onPointerEnter={() => setPointedId(hit.assetId)}
                      onClick={() => setSelectedId(selectedId === hit.assetId ? null : hit.assetId)}
                      className={`flex w-full items-center gap-2 border-0 bg-transparent px-4 py-1.5 text-left hover:bg-hover ${selectedId === hit.assetId ? 'bg-primary/20' : ''}`}
                    >
                      <span aria-hidden className="size-2.5 shrink-0 rounded-[3px] border-2" style={{ borderColor: `var(${overallLevelColorProperty(levels.get(hit.assetId) ?? null)})` }} />
                      <Text as="span" variant="content-compact" className="min-w-0 flex-1 truncate text-default-primary" title={nameOf(hit.assetId)}>{nameOf(hit.assetId)}</Text>
                      {isMulti && <Text as="span" variant="content-compact" className="shrink-0 text-default-secondary">{plural(hit.distance, { one: '# link', other: '# links' })}</Text>}
                      <Text as="span" variant="content-compact" className="shrink-0 text-default-secondary">
                        {hit.weakest === null ? directLabel(hit.assetId) : getLinkStrengthLabel(hit.weakest)}
                      </Text>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {atStake.length > 0 && (
            <section className="flex flex-col gap-1 px-4 py-3" style={{ borderTop: SUBTLE_BORDER }}>
              <Text as="h3" variant="content-compact" className="m-0 text-default-secondary uppercase"><Trans>Requirements at stake</Trans></Text>
              <Text variant="content-compact" className="m-0 text-default-secondary">
                <Trans>At stake: this outage would put it at risk. Broken: a risk scenario of the scope breaks it today, outage or not.</Trans>
              </Text>
              {atStake.map(({ node }) => (
                <Text as="span" key={node.id} variant="content-compact" className="flex items-center gap-2 text-default-primary">
                  <span className="min-w-0 flex-1 truncate" title={node.requirement.name}>{node.requirement.name}</span>
                  {node.broken && <BrokenTag />}
                </Text>
              ))}
            </section>
          )}
        </aside>
      </div>
      {picker}
    </Paper>
  );
};
