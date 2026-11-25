import { Button, Paper, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Plural, Trans } from '@lingui/react/macro';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import type { DependencyGraphView } from '../graph-view-options';
import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel, SupportToPrimaryLinkRole } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { compareText } from '@app/utils/text-fold';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowUpRight, Circle, Radar, Repeat, Unplug, X } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { BlastRadiusHit, FailingAsset } from '../blast-radius-utils';
import type { RequirementAtStake } from '../primary-asset-graph-utils';
import type { ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { ColumnGraphLegendContent } from '../../../components/shared/column-graph-legend';
import type { BlastRadiusNode, DrawnSource, RequirementEnd } from './blast-radius-graph';
import { readCanvasColor } from '../../../components/shared/column-graph-paint';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { formatList } from '../../../utils/format-list';
import { useBlastThreshold } from '../blast-radius-threshold';
import { blastWalk, combinedBlastRadius, compareFallen, failingReachedByAnother, loopReturn, MAX_FAILING_ASSETS, pickedPrimaryAssets, radialLayout, requirementSlotId, requirementSlots, strengthTally } from '../blast-radius-utils';
import { requirementsAtStakeThrough } from '../downstream-impact-utils';
import { getLinkRoleLabel } from '../link-role-labels';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { requirementsAtStake } from '../primary-asset-graph-utils';
import { useGraphArrangement } from '../use-graph-arrangement';
import { usePrimaryAssetChain } from '../use-primary-asset-chain';
import { useAssetPages } from '../hooks/use-asset-pages';
import { blastRadiusImageCaption, blastRadiusSummary } from './blast-radius-image-caption';
import { BlastRadiusGraph, sourceBox } from './blast-radius-graph';
import { FailingAssetPicker } from './failing-asset-picker';
import { overallLevelColorProperty } from './primary-asset-graph';
import { StrengthChip } from './primary-asset-graph-card';
import { BrokenTag } from './primary-asset-graph-panels';

const GRAPH_HEIGHT = 460;
const PAGE_BOTTOM_GAP = 24;
const RING_GAP = 190;
/** Along a ring, between two neighbours: a node and a short name beside it. */
const MIN_ARC = 80;
const MAX_RING_GAP = 380;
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

interface ChosenSource {
  id: string,
  name: string,
  kind: 'primary' | 'supporting',
}

interface BlastRadiusCardProps {
  centreId: string,
  organizationId: string,
  /** A supporting asset's name, which the risk scope's primary assets do not hold. */
  centreName?: string,
  /** On a supporting asset, the primary assets it supports: the first ring, reached by links without strength. */
  directPrimaryAssetIds?: ReadonlyArray<string>,
  /** The roles of those links, which stand in for their strength. */
  directRoles?: ReadonlyMap<string, ReadonlyArray<SupportToPrimaryLinkRole>>,
  /** Offered from the selected asset, to look at its own blast radius; left out where the centre is the page's asset. */
  onCentreChange?: (assetId: string) => void,
  /** The assets failing with the centre, primary or supporting, in the order they were added. */
  extraSourceIds: ReadonlyArray<string>,
  onExtraSourceIdsChange: (ids: Array<string>) => void,
  /** Where the centre can change too: given the selected primary assets, the first becomes the centre. Left out, the centre stays and the selection fails with it. */
  onFailingIdsChange?: (ids: Array<string>) => void,
  toolbar?: ColumnGraphToolbarSlots<DependencyGraphView>,
}

interface FallenGroup {
  key: string,
  title: string,
  hits: Array<BlastRadiusHit>,
}

const LoopPartnerLine: FunctionComponent<{ partner: string }> = ({ partner }) => (
  <span className="flex min-w-0 items-center gap-1 txt-sub-content text-[color:var(--fds-color-feedback-warning-primary)]">
    <Repeat className="size-3 shrink-0" aria-hidden />
    <span className="truncate" title={partner}><Trans>{partner} also needs it</Trans></span>
  </span>
);

/**
 * Answers "if this asset stops, what falls with it, how far and how surely", on a radial drawing
 * centred on it, and the same for several assets failing at once.
 */
export const BlastRadiusCard: FunctionComponent<BlastRadiusCardProps> = ({
  centreId,
  organizationId,
  centreName: givenCentreName,
  directPrimaryAssetIds,
  directRoles,
  onCentreChange,
  extraSourceIds,
  onExtraSourceIdsChange,
  onFailingIdsChange,
  toolbar,
}) => {
  const trpc = useTRPC();
  const chain = usePrimaryAssetChain(organizationId);
  const arrangement = useGraphArrangement('blast-radius', centreId);
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const pages = useAssetPages();
  const { shown, setShown } = useBlastThreshold();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pointedId, setPointedId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const areaRef = useRef<HTMLDivElement>(null);
  const [graphHeight, setGraphHeight] = useState(GRAPH_HEIGHT);
  const isLoaded = chain !== null;

  const { data: supportingAssets } = useQuery(trpc.supportingAssets.listSupportingAssets.queryOptions({
    organizationId,
    limit: SUPPORTING_ASSET_OPTIONS_LIMIT,
    sortBy: 'mapped',
    membershipOrganizationId: organizationId,
  }));
  const primaryNames = new Map((chain?.assets ?? []).map((asset) => [asset.id, asset.name]));
  const supportingNames = new Map((supportingAssets?.items ?? []).map((asset) => [asset.id, asset.name ?? asset.derivedName ?? '']));
  const extraSources = chain === null ? [] : [...new Set(extraSourceIds)].filter((id) => id !== centreId).flatMap((id): Array<ChosenSource> => {
    const primaryName = primaryNames.get(id);
    if (primaryName !== undefined) {
      return [{ id, name: primaryName, kind: 'primary' }];
    }
    const supportingName = supportingNames.get(id);
    return supportingName === undefined && supportingAssets !== undefined ? [] : [{ id, name: supportingName ?? '', kind: 'supporting' }];
  }).slice(0, MAX_FAILING_ASSETS - 1);
  const setExtraSources = (sources: ReadonlyArray<ChosenSource>): void => onExtraSourceIdsChange(sources.map((source) => source.id));
  const supportingSources = extraSources.filter((source) => source.kind === 'supporting');
  const supportingLinks = useQueries({
    queries: supportingSources.map((source) => trpc.assetDependencies.getSupportToPrimaryLinksBySupportingAssetId.queryOptions({ supportingAssetId: source.id })),
  });

  useEffect(() => {
    const area = areaRef.current;
    if (!isLoaded || isFullScreen || area === null) {
      return;
    }
    const fit = (): void => {
      const top = area.getBoundingClientRect().top + window.scrollY;
      setGraphHeight(Math.max(GRAPH_HEIGHT, Math.floor(window.innerHeight - top - PAGE_BOTTOM_GAP - 44)));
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

  if (chain === null) {
    return (
      <Paper className="flex items-center justify-center p-10" style={{ minHeight: GRAPH_HEIGHT }}>
        <Spinner size="xl" />
      </Paper>
    );
  }

  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const levels = new Map<string, SecurityNeedLevel | null>(chain.model.nodes.map((node) => [node.id, node.overallLevel]));
  const centreName = givenCentreName ?? names.get(centreId) ?? '';
  const chosen: Array<ChosenSource> = [
    { id: centreId, name: centreName, kind: directPrimaryAssetIds === undefined ? 'primary' : 'supporting' },
    ...extraSources,
  ];
  for (const source of chosen) {
    names.set(source.id, source.name);
  }
  const nameOf = (id: string): string => names.get(id) ?? '';

  const roles = new Map<string, ReadonlyArray<SupportToPrimaryLinkRole>>(directRoles ?? []);
  const directOf = new Map<string, ReadonlyArray<string>>();
  if (directPrimaryAssetIds !== undefined) {
    directOf.set(centreId, directPrimaryAssetIds);
  }
  supportingSources.forEach((source, index) => {
    const linksOfSource = (supportingLinks[index]?.data ?? []).filter((link) => link.organizationId === organizationId);
    directOf.set(source.id, linksOfSource.map((link) => link.primaryAssetId));
    linksOfSource.forEach((link) => roles.set(link.primaryAssetId, link.roles));
  });
  const failing: Array<FailingAsset> = chosen.map((source) => ({ id: source.id, directIds: directOf.get(source.id) }));
  const isMulti = chosen.length > 1;
  const drawnSources: Array<DrawnSource> = chosen.map((source, index) => ({
    id: source.id,
    name: source.name,
    color: readCanvasColor(SOURCE_COLOR_PROPERTIES[index % SOURCE_COLOR_PROPERTIES.length], '#e51e10'),
  }));
  const sourceColorOf = (id: string): string => {
    const index = chosen.findIndex((source) => source.id === id);
    return `var(${SOURCE_COLOR_PROPERTIES[Math.max(0, index) % SOURCE_COLOR_PROPERTIES.length]})`;
  };

  const walks = new Map(failing.map((source) => [source.id, blastWalk(chain.links, source.id, source.directIds)]));
  const tally = strengthTally([...walks.values()], new Set(chosen.map((source) => source.id)));
  const reachedFailingCount = isMulti ? failingReachedByAnother(walks).length : 0;
  const radius = combinedBlastRadius(chain.links, failing, new Set(shown));
  const rootId = isMulti ? SEVERAL_FAILING_ROOT : centreId;
  const sourceSlots: Array<BlastRadiusHit> = isMulti
    ? chosen.map((source) => ({
      assetId: source.id, distance: 0, path: [rootId, source.id], weakest: null, loopPath: null,
      parentId: rootId, linkStrength: null, isContext: false, reachedBy: [source.id],
    }))
    : [];
  const falling = radius.hits.filter((hit) => !hit.isContext);
  const direct = falling.filter((hit) => hit.distance === 1).length;
  const directCount = falling.filter((hit) => hit.weakest === null).length;
  const loops = falling.filter((hit) => hit.loopPath !== null).length;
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
    RING_GAP,
    MIN_ARC,
    MAX_RING_GAP,
    levels,
    new Map(chosen.map((source) => [source.id, sourceBox(source.name)])),
  );
  const requirementEnds: Array<RequirementEnd> = atStake.map((entry) => ({
    id: requirementSlotId(entry.node.id),
    name: entry.node.requirement.name,
    broken: entry.node.broken,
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
  const loopPartnerOf = (hit: BlastRadiusHit): string | null => (hit.loopPath === null ? null : nameOf(loopReturn(hit.loopPath, new Set()).partnerId));
  const selectedPartner = selected === null ? null : loopPartnerOf(selected);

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

  const openAsset = (assetId: string): void => {
    void navigate({
      to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/dependencies',
      params: { tenantId, organizationId, primaryAssetId: assetId },
    });
  };

  const chosenIds = new Set(chosen.map((source) => source.id));
  const removeLabel = (name: string): string => t`Remove ${name} from the failing assets`;
  const options: Array<ChosenSource> = [
    ...chain.assets.map((asset): ChosenSource => ({ id: asset.id, name: asset.name, kind: 'primary' })),
    ...(supportingAssets?.items ?? []).map((asset): ChosenSource => ({ id: asset.id, name: asset.name ?? asset.derivedName ?? '', kind: 'supporting' })),
  ].filter((option) => !chosenIds.has(option.id) && option.name !== '').sort((first, second) => compareText(first.name, second.name));
  const addSource = (source: ChosenSource): void => {
    setExtraSources([...extraSources, source]);
    setSelectedId(null);
  };

  const requirementOfSlot = new Map(atStake.map((entry) => [requirementSlotId(entry.node.id), entry.node.id]));
  const canAddSource = chosen.length < MAX_FAILING_ASSETS;
  const nodeActions = (node: BlastRadiusNode): Array<ColumnGraphNodeAction> => {
    const requirementId = requirementOfSlot.get(node.id);
    if (requirementId !== undefined) {
      return [{
        id: 'open',
        label: t`Open the requirement`,
        icon: <ArrowUpRight className="size-4" />,
        onSelect: () => {
          void navigate({ to: '/$tenantId/{-$organizationId}/requirements/$requirementId', params: { tenantId, organizationId, requirementId } });
        },
      }];
    }
    const sourceIndex = chosen.findIndex((source) => source.id === node.id);
    const source = chosen[sourceIndex];
    const centreHere: ColumnGraphNodeAction = {
      id: 'blast-radius',
      label: t`Centre the blast radius here`,
      icon: <Radar className="size-4" />,
      onSelect: () => (onCentreChange === undefined ? pages.showBlastRadius('primary', node.id) : onCentreChange(node.id)),
    };
    if (source === undefined) {
      return [
        centreHere,
        {
          id: 'fail-too',
          label: t`Make it fail too`,
          icon: <Unplug className="size-4" />,
          onSelect: () => addSource({ id: node.id, name: node.name, kind: 'primary' }),
          disabledReason: canAddSource ? undefined : t`No more failing assets can be added`,
        },
        { id: 'open', label: t`Open the asset`, icon: <ArrowUpRight className="size-4" />, onSelect: () => openAsset(node.id) },
      ];
    }
    const { kind, name } = source;
    const centreOnSource = kind === 'supporting' ? { ...centreHere, onSelect: () => pages.showBlastRadius('supporting', node.id) } : centreHere;
    return [
      sourceIndex === 0 ? { ...centreHere, disabledReason: t`The blast radius is centred here` } : centreOnSource,
      {
        id: 'open',
        label: t`Open the asset`,
        icon: <ArrowUpRight className="size-4" />,
        onSelect: () => pages.openAsset(kind, node.id),
      },
      {
        id: 'remove',
        label: removeLabel(name),
        icon: <X className="size-4" />,
        onSelect: () => setExtraSources(extraSources.filter((extra) => extra.id !== node.id)),
        disabledReason: sourceIndex === 0 ? t`The blast radius is centred on it` : undefined,
      },
    ];
  };

  const failSelection = (nodeIds: ReadonlyArray<string>): Array<ColumnGraphNodeAction> => {
    const picked = pickedPrimaryAssets(nodeIds, new Set(primaryNames.keys()), MAX_FAILING_ASSETS);
    const failingWithCentre = picked.filter((id) => id !== centreId).slice(0, MAX_FAILING_ASSETS - 1);
    const hasNothingToAdd = onFailingIdsChange === undefined && failingWithCentre.length === 0;
    return [{
      id: 'fail-selection',
      label: t`Make the selection fail`,
      icon: <Unplug className="size-4" />,
      onSelect: () => (onFailingIdsChange === undefined ? onExtraSourceIdsChange(failingWithCentre) : onFailingIdsChange(picked)),
      disabledReason: picked.length === 0 ? t`Select a primary asset first` : hasNothingToAdd ? t`The blast radius is centred on it` : undefined,
    }];
  };

  const fallingCount = falling.length;
  const requirementCount = atStake.length;
  const hiddenCount = radius.hiddenCount;
  const chosenNames = formatList(chosen.map((source) => source.name));
  const legend: ColumnGraphLegendContent = {
    sections: [
      {
        id: 'nodes',
        title: t`Nodes`,
        rows: [
          { id: 'rings', label: t`Rings: links away from the failing asset`, swatch: <Circle className="size-3 text-default-secondary" aria-hidden /> },
          {
            id: 'border',
            label: t`Square border: overall level`,
            swatch: <span aria-hidden className="size-2.5 rounded-[3px] border-2 border-[color:var(--fds-text-default-secondary)]" />,
          },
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
          {
            id: 'line',
            label: t`Line: strength of the link the outage travels`,
            swatch: <span aria-hidden className="h-0 w-5 border-t-2 border-[color:var(--fds-text-default-secondary)]" />,
          },
          {
            id: 'loop',
            label: t`a loop: a failing asset, or an asset on its path, also needs it`,
            swatch: <Repeat className="size-3 text-[color:var(--fds-color-feedback-warning-primary)]" aria-hidden />,
          },
        ],
      },
    ],
  };

  return (
    <Paper className={`@container flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      <div className="flex flex-col gap-2 px-4 py-3" style={{ borderBottom: SUBTLE_BORDER }}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="txt-sub-content text-default-secondary"><Trans>Failing</Trans></span>
          {chosen.map((source, index) => (
            <span key={source.id} className="flex items-center gap-1.5 rounded-full border border-elevation-subtle-soft py-0.5 pl-2.5 pr-1.5 txt-sub-content text-default-primary">
              <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: sourceColorOf(source.id) }} />
              <span className="max-w-[260px] truncate" title={source.name}>{source.name}</span>
              {index > 0 && (
                <button
                  type="button"
                  aria-label={removeLabel(source.name)}
                  className="flex size-5 items-center justify-center rounded-full border-0 bg-transparent text-default-secondary hover:bg-hover"
                  onClick={() => setExtraSources(extraSources.filter((extra) => extra.id !== source.id))}
                >
                  <X className="size-3" aria-hidden />
                </button>
              )}
            </span>
          ))}
          {chosen.length < MAX_FAILING_ASSETS && (
            <FailingAssetPicker options={options} label={t`Add a failing asset`} onPick={addSource} />
          )}
        </div>
        <p className="text-default-primary">
          {fallingCount === 0 && <Trans>If {chosenNames} stops, no primary asset falls through the links shown.</Trans>}
          {fallingCount > 0 && !isMulti && (
            <Trans>
              If <strong>{centreName}</strong> stops: <Plural value={fallingCount} one="# primary asset falls" other="# primary assets fall" />, {direct} directly.
            </Trans>
          )}
          {fallingCount > 0 && isMulti && (
            <Trans>
              If <strong>{chosenNames}</strong> stop: <Plural value={fallingCount} one="# primary asset falls" other="# primary assets fall" />.
            </Trans>
          )}
          {fallingCount > 0 && isMulti && whicheverCount > 0 && ` ${plural(whicheverCount, {
            one: '# of them would fall even if only one of the failing assets stopped.',
            other: '# of them would fall even if only one of the failing assets stopped.',
          })}`}
          {reachedFailingCount > 0 && ` ${plural(reachedFailingCount, {
            one: '# failing asset is also reached by another one: it counts as failing, not as fallen.',
            other: '# failing assets are also reached by another one: they count as failing, not as fallen.',
          })}`}
          {' '}
          {requirementCount > 0 && plural(requirementCount, { one: '# requirement at stake', other: '# requirements at stake' })}
          {requirementCount > 0 && brokenCount > 0 && ` (${plural(brokenCount, { one: '# broken', other: '# broken' })})`}
          {requirementCount > 0 && '.'}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {directCount > 0 && (
            <span className="txt-sub-content text-default-secondary">
              {plural(directCount, { one: '# supported directly, always shown', other: '# supported directly, always shown' })}
            </span>
          )}
          <span className="txt-sub-content text-default-secondary"><Trans>Weakest link</Trans></span>
          <div role="group" aria-label={t`Show the primary assets reached through each weakest link`} className="flex flex-wrap items-center gap-2">
            {PRIMARY_TO_PRIMARY_LINK_STRENGTHS.map((strength) => (
              <StrengthChip
                key={strength}
                strength={strength}
                count={tally[strength]}
                shown={shown.includes(strength)}
                onToggle={() => toggle(strength)}
              />
            ))}
          </div>
          {hiddenCount > 0 && (
            <span className="txt-sub-content text-default-secondary">
              {plural(hiddenCount, { one: '# hidden by the threshold', other: '# hidden by the threshold' })}
            </span>
          )}
          {loops > 0 && (
            <span className="flex flex-col gap-0.5 txt-sub-content text-[color:var(--fds-color-feedback-warning-primary)]">
              <span className="flex items-center gap-1">
                <Repeat className="size-3.5 shrink-0" aria-hidden />
                {plural(loops, {
                  one: 'Loop: # of these assets both depends on a failing asset and is needed by it',
                  other: 'Loops: # of these assets both depend on a failing asset and are needed by it',
                })}
              </span>
              <span><Trans>These assets and a failing asset need each other: restoring one needs the other, so their restart has to be planned together.</Trans></span>
            </span>
          )}
        </div>
      </div>
      <div className={`grid grid-cols-[minmax(0,1fr)] @[880px]:grid-cols-[minmax(0,1fr)_minmax(260px,340px)] ${isFullScreen ? 'min-h-0 flex-1' : ''}`}>
        <div ref={areaRef} className="relative flex min-w-0 flex-col">
          <BlastRadiusGraph
            rootId={rootId}
            sources={drawnSources}
            hits={radius.hits}
            layout={layout}
            names={names}
            levels={levels}
            selectedId={selectedId}
            pointedId={pointedId}
            onSelect={(id) => setSelectedId(id !== null && chosenIds.has(id) ? null : id)}
            fitSignal={fitSignal}
            arrangement={arrangement}
            isFullScreen={isFullScreen}
            onToggleFullScreen={() => {
              setIsFullScreen((current) => !current);
              setFitSignal((signal) => signal + 1);
            }}
            height={isFullScreen ? undefined : graphHeight}
            requirementEnds={requirementEnds}
            nodeActions={nodeActions}
            selectionActions={failSelection}
            toolbar={{ ...toolbar, legend }}
            imageCaption={() => blastRadiusImageCaption({
              sources: drawnSources,
              hits: radius.hits,
              levels,
              summary: blastRadiusSummary({ isMulti, names: isMulti ? chosenNames : centreName, fallingCount, directCount: direct, whicheverCount }),
              requirementCount,
              brokenCount,
              hiddenCount,
            })}
          />
        </div>
        {/* The borders are arbitrary properties: `fds.css` ships the plain border names unlayered, which would beat the container variants. */}
        <aside
          aria-label={t`What falls, ring by ring`}
          className="flex min-w-0 flex-col overflow-y-auto [border-top:1px_solid_var(--fds-border-elevation-subtle-soft)] @[880px]:[border-top:0] @[880px]:[border-left:1px_solid_var(--fds-border-elevation-subtle-soft)]"
          style={{ maxHeight: isFullScreen ? '100%' : graphHeight }}
          onPointerLeave={() => setPointedId(null)}
        >
          {selected !== null && (
            <div className="flex flex-col gap-1 px-4 py-3" style={{ borderBottom: SUBTLE_BORDER }}>
              <span className="font-medium text-default-primary">{nameOf(selected.assetId)}</span>
              <span className="txt-sub-content text-default-secondary">
                {plural(selected.distance, { one: '# link away', other: '# links away' })}
                {selected.distance > 1 && ` · ${selected.path.slice(1, -1).map(nameOf).join(' → ')}`}
              </span>
              <span className="txt-sub-content text-default-secondary">
                {selectedWeakest === null ? directLabel(selected.assetId) : t`Weakest link: ${selectedWeakest}`}
              </span>
              {isMulti && selected.reachedBy.length > 0 && (
                <span className="txt-sub-content text-default-secondary"><Trans>Falls if any of these fails: {selectedSources}</Trans></span>
              )}
              {selectedLoop !== null && (
                <span className="txt-sub-content text-[color:var(--fds-color-feedback-warning-primary)]">
                  <Trans>A loop: {selectedPartner} also needs it, through {selectedLoop}. It falls all the same, losing what it depends on.</Trans>
                </span>
              )}
              <div className="mt-1 flex flex-wrap gap-2">
                {chosen.length < MAX_FAILING_ASSETS && (
                  <Button priority="secondary" onClick={() => addSource({ id: selected.assetId, name: nameOf(selected.assetId), kind: 'primary' })}>
                    <Trans>Make it fail too</Trans>
                  </Button>
                )}
                {onCentreChange !== undefined && (
                  <Button priority="tertiary" onClick={() => onCentreChange(selected.assetId)}>
                    <Trans>Centre the blast radius here</Trans>
                  </Button>
                )}
                <Button priority="tertiary" onClick={() => openAsset(selected.assetId)}>
                  <Trans>Open the asset</Trans>
                </Button>
              </div>
            </div>
          )}
          {groups.map((group) => (
            <section key={group.key} className="flex flex-col">
              <h3 className="sticky top-0 m-0 bg-[var(--fds-bg-elevation-default-layer-1)] px-4 py-2 txt-container-title text-default-secondary">
                {group.title} · {group.hits.length}
              </h3>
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
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate txt-sub-content text-default-primary" title={nameOf(hit.assetId)}>{nameOf(hit.assetId)}</span>
                        {hit.loopPath !== null && <LoopPartnerLine partner={loopPartnerOf(hit) ?? ''} />}
                      </span>
                      {isMulti && <span className="shrink-0 txt-sub-content text-default-secondary">{plural(hit.distance, { one: '# link', other: '# links' })}</span>}
                      <span className="shrink-0 txt-sub-content text-default-secondary">
                        {hit.weakest === null ? directLabel(hit.assetId) : getLinkStrengthLabel(hit.weakest)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {atStake.length > 0 && (
            <section className="flex flex-col gap-1 px-4 py-3" style={{ borderTop: SUBTLE_BORDER }}>
              <h3 className="m-0 txt-container-title text-default-secondary"><Trans>Requirements at stake</Trans></h3>
              <p className="m-0 txt-sub-content text-default-secondary">
                <Trans>At stake: this outage would put it at risk. Broken: a risk scenario of the scope breaks it today, outage or not.</Trans>
              </p>
              {atStake.map(({ node }) => (
                <span key={node.id} className="flex items-center gap-2 txt-sub-content text-default-primary">
                  <span className="min-w-0 flex-1 truncate" title={node.requirement.name}>{node.requirement.name}</span>
                  {node.broken && <BrokenTag />}
                </span>
              ))}
            </section>
          )}
        </aside>
      </div>
    </Paper>
  );
};
