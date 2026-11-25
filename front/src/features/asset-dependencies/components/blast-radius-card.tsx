import { Button, Paper, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Plural, Trans } from '@lingui/react/macro';
import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel, SupportToPrimaryLinkRole } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { useNavigate } from '@tanstack/react-router';
import { Repeat } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useTenant } from '../../../providers/tenant-provider';
import { blastRadius, blastWalk, compareFallen, radialLayout } from '../blast-radius-utils';
import { requirementsAtStakeThrough } from '../downstream-impact-utils';
import { getLinkRoleLabel } from '../link-role-labels';
import { formatList } from '../../../utils/format-list';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { requirementsAtStake } from '../primary-asset-graph-utils';
import { usePrimaryAssetChain } from '../use-primary-asset-chain';
import { BlastRadiusGraph } from './blast-radius-graph';
import { overallLevelColorProperty } from './primary-asset-graph';
import { StrengthChip } from './primary-asset-graph-card';
import { BrokenTag } from './primary-asset-graph-panels';

const GRAPH_HEIGHT = 460;
const PAGE_BOTTOM_GAP = 24;
const RING_GAP = 190;
/** Along a ring, between two neighbours: a node and a short name beside it. */
const MIN_ARC = 80;
const MAX_RING_GAP = 380;
const SHOWN_BY_DEFAULT: ReadonlyArray<PrimaryToPrimaryLinkStrength> = ['critical', 'important'];
// eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy
const SUBTLE_BORDER = '1px solid var(--fds-border-elevation-subtle-soft)';

interface BlastRadiusCardProps {
  centreId: string,
  organizationId: string,
  /** A supporting asset's name, which the risk scope's primary assets do not hold. */
  centreName?: string,
  /** On a supporting asset, the primary assets it supports: the first ring, reached by links without strength. */
  directPrimaryAssetIds?: ReadonlyArray<string>,
  /** The roles of those links, which stand in for their strength. */
  directRoles?: ReadonlyMap<string, ReadonlyArray<SupportToPrimaryLinkRole>>,
  /** The strengths shown, shared with the columns layout of the same page; held here when left out. */
  shown?: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  onShownChange?: (shown: Array<PrimaryToPrimaryLinkStrength>) => void,
  /** Offered from the selected asset, to look at its own blast radius; left out where the centre is the page's asset. */
  onCentreChange?: (assetId: string) => void,
}

/** Answers "if this asset stops, what falls with it, how far and how surely", on a radial drawing centred on it. */
export const BlastRadiusCard: FunctionComponent<BlastRadiusCardProps> = ({
  centreId,
  organizationId,
  centreName: givenCentreName,
  directPrimaryAssetIds,
  directRoles,
  shown: givenShown,
  onShownChange,
  onCentreChange,
}) => {
  const chain = usePrimaryAssetChain(organizationId);
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const [ownShown, setOwnShown] = useState<ReadonlyArray<PrimaryToPrimaryLinkStrength>>(SHOWN_BY_DEFAULT);
  const shown = givenShown ?? ownShown;
  const setShown = (next: Array<PrimaryToPrimaryLinkStrength>): void => (onShownChange === undefined ? setOwnShown(next) : onShownChange(next));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pointedId, setPointedId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const areaRef = useRef<HTMLDivElement>(null);
  const [graphHeight, setGraphHeight] = useState(GRAPH_HEIGHT);
  const isLoaded = chain !== null;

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
  const nameOf = (id: string): string => names.get(id) ?? '';
  const centreName = givenCentreName ?? nameOf(centreId);
  const allHits = blastWalk(chain.links, centreId, directPrimaryAssetIds);
  const radius = blastRadius(chain.links, centreId, allHits, new Set(shown));
  const layout = radialLayout(centreId, radius.hits, names, RING_GAP, MIN_ARC, MAX_RING_GAP, levels);
  const falling = radius.hits.filter((hit) => !hit.isContext);
  const direct = falling.filter((hit) => hit.distance === 1).length;
  const directCount = falling.filter((hit) => hit.weakest === null).length;
  const loops = falling.filter((hit) => hit.loopPath !== null).length;
  const fallingIds = new Set(falling.map((hit) => hit.assetId));
  const atStake = (directPrimaryAssetIds === undefined ? requirementsAtStake(chain.model, centreId) : requirementsAtStakeThrough(chain.model, directPrimaryAssetIds))
    .filter((entry) => entry.reach.kind === 'own' || fallingIds.has(entry.reach.assetId));
  const directLabel = (assetId: string): string => {
    const roles = directRoles?.get(assetId) ?? [];
    return roles.length === 0 ? t`Direct` : formatList(roles.map(getLinkRoleLabel));
  };
  const brokenCount = atStake.filter((entry) => entry.node.broken).length;
  const rings = [...new Set(falling.map((hit) => hit.distance))].sort((a, b) => a - b);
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

  const toggle = (strength: PrimaryToPrimaryLinkStrength): void => setShown(shown.includes(strength)
    ? shown.filter((candidate) => candidate !== strength)
    : PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((candidate) => candidate === strength || shown.includes(candidate)));

  const openAsset = (assetId: string): void => {
    void navigate({
      to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/dependencies',
      params: { tenantId, organizationId, primaryAssetId: assetId },
    });
  };

  const fallingCount = falling.length;
  const requirementCount = atStake.length;
  const hiddenCount = radius.hiddenCount;

  return (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      <div className="flex flex-col gap-2 px-4 py-3" style={{ borderBottom: SUBTLE_BORDER }}>
        <p className="text-default-primary">
          {fallingCount === 0
            ? <Trans>If {centreName} stops, no primary asset falls through the links shown.</Trans>
            : (
              <Trans>
                If <strong>{centreName}</strong> stops: <Plural value={fallingCount} one="# primary asset falls" other="# primary assets fall" />, {direct} directly.
              </Trans>
            )}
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
                count={allHits.filter((hit) => hit.weakest === strength).length}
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
            <span className="flex items-center gap-1 txt-sub-content text-[color:var(--fds-color-feedback-warning-primary)]">
              <Repeat className="size-3.5" aria-hidden />
              {plural(loops, { one: '# of them is also needed by this asset: a loop', other: '# of them are also needed by this asset: loops' })}
            </span>
          )}
        </div>
      </div>
      <div className={`flex flex-wrap ${isFullScreen ? 'min-h-0 flex-1' : ''}`}>
        <div ref={areaRef} className="relative flex min-w-0 flex-[1_1_360px] flex-col">
          <BlastRadiusGraph
            centreId={centreId}
            centreName={centreName}
            hits={radius.hits}
            layout={layout}
            names={names}
            levels={levels}
            selectedId={selectedId}
            pointedId={pointedId}
            onSelect={setSelectedId}
            fitSignal={fitSignal}
            isFullScreen={isFullScreen}
            onToggleFullScreen={() => {
              setIsFullScreen((current) => !current);
              setFitSignal((signal) => signal + 1);
            }}
            height={isFullScreen ? undefined : graphHeight}
          />
        </div>
        <aside
          aria-label={t`What falls, ring by ring`}
          className="flex min-w-0 flex-[1_1_260px] flex-col overflow-y-auto lg:max-w-[340px]"
          style={{ borderLeft: SUBTLE_BORDER, maxHeight: isFullScreen ? '100%' : graphHeight }}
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
              {selectedLoop !== null && (
                <span className="txt-sub-content text-[color:var(--fds-color-feedback-warning-primary)]">
                  <Trans>A loop: {centreName} also needs it, through {selectedLoop}. It falls all the same, losing what it depends on.</Trans>
                </span>
              )}
              <div className="mt-1 flex flex-wrap gap-2">
                {onCentreChange !== undefined && (
                  <Button priority="secondary" onClick={() => onCentreChange(selected.assetId)}>
                    <Trans>Centre the blast radius here</Trans>
                  </Button>
                )}
                <Button priority="tertiary" onClick={() => openAsset(selected.assetId)}>
                  <Trans>Open the asset</Trans>
                </Button>
              </div>
            </div>
          )}
          {rings.map((ring) => {
            const onRing = falling.filter((hit) => hit.distance === ring).sort(compareFallen(names, levels));
            const count = onRing.length;
            return (
              <section key={ring} className="flex flex-col">
                <h3 className="sticky top-0 m-0 bg-[var(--fds-bg-elevation-default-layer-1)] px-4 py-2 txt-container-title text-default-secondary">
                  {plural(ring, { one: '# link', other: '# links' })} · {count}
                </h3>
                <ul className="m-0 flex list-none flex-col p-0">
                  {onRing.map((hit) => (
                    <li key={hit.assetId}>
                      <button
                        type="button"
                        aria-pressed={selectedId === hit.assetId}
                        onPointerEnter={() => setPointedId(hit.assetId)}
                        onClick={() => setSelectedId(selectedId === hit.assetId ? null : hit.assetId)}
                        className={`flex w-full items-center gap-2 border-0 bg-transparent px-4 py-1.5 text-left hover:bg-hover ${selectedId === hit.assetId ? 'bg-primary/20' : ''}`}
                      >
                        <span aria-hidden className="size-2.5 shrink-0 rounded-[3px] border-2" style={{ borderColor: `var(${overallLevelColorProperty(levels.get(hit.assetId) ?? null)})` }} />
                        <span className="min-w-0 flex-1 truncate txt-sub-content text-default-primary" title={nameOf(hit.assetId)}>{nameOf(hit.assetId)}</span>
                        {hit.loopPath !== null && <Repeat className="size-3 shrink-0 text-[color:var(--fds-color-feedback-warning-primary)]" aria-label={t`Reached round a loop`} />}
                        <span className="shrink-0 txt-sub-content text-default-secondary">
                          {hit.weakest === null ? directLabel(hit.assetId) : getLinkStrengthLabel(hit.weakest)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {atStake.length > 0 && (
            <section className="flex flex-col gap-1 px-4 py-3" style={{ borderTop: SUBTLE_BORDER }}>
              <h3 className="m-0 txt-container-title text-default-secondary"><Trans>Requirements at stake</Trans></h3>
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
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 txt-sub-content text-default-secondary" style={{ borderTop: SUBTLE_BORDER }}>
        <span><Trans>Rings: links away from the failing asset</Trans></span>
        <span><Trans>Line: strength of the link the outage travels</Trans></span>
        <span><Trans>Square border: overall level</Trans></span>
        <span className="flex items-center gap-1"><Repeat className="size-3 text-[color:var(--fds-color-feedback-warning-primary)]" aria-hidden /><Trans>also needed by the failing asset: a loop</Trans></span>
      </div>
    </Paper>
  );
};
